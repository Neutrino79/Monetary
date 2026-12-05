"""Investments: platforms, holdings, buys and sells (FIFO lots), prices, and the numbers built from them.

The ledger carries investments at cost (docs/INVESTMENTS.md). A buy is a TRANSFER from the platform's cash
account to its hidden holdings account; a sell is a TRANSFER of the cost back, plus an ordinary income or
expense entry for the gain or loss. Value, unrealised gain and XIRR are computed here from lots and prices
and are never posted. Every entry created here is locked against editing from the transaction screens
(the edit policies check `entry_belongs_to_investment`)."""

from __future__ import annotations

from datetime import date as _date

from monetary.application import account_service, ledger_service
from monetary.application.posting_strategies import simple as simple_strategy
from monetary.application.posting_strategies import transfer as transfer_strategy
from monetary.domain import investments as inv
from monetary.domain.enums import AccountType, LedgerMode
from monetary.domain.exceptions import ConflictError, NotFoundError, ValidationError
from monetary.domain.money import Money
from monetary.domain.time_utils import local_today, parse_local_to_utc_iso, utc_iso_to_local_date, utc_now_iso
from monetary.infrastructure import investment_repository as irepo
from monetary.infrastructure import repositories as repo

GAINS_CATEGORY = "Investment gains"
LOSSES_CATEGORY = "Investment losses"
# --------------------------------------------------------------------------- #
# platforms and holdings
# --------------------------------------------------------------------------- #

def create_platform(conn, owner, *, name) -> dict:
    name = (name or "").strip()
    if not name:
        raise ValidationError("Platform name is required.")
    currency = owner["home_currency_code"]
    held_name = f"{name} (holdings)"
    if repo.account_name_exists(conn, AccountType.ASSET.value, held_name):
        raise ValidationError(f"An account named {held_name!r} already exists.")
    cash = account_service.create_account(conn, name=name, account_type=AccountType.ASSET.value,
                                          currency_code=currency, subtype="bank")
    now = utc_now_iso()
    held = repo.create_account(conn, name=held_name, account_type=AccountType.ASSET.value,
                               currency_code=currency, subtype="bank", is_system=True, now=now)
    irepo.create_platform(conn, account_id=cash["id"], holdings_account_id=held["id"], now=now)
    return cash


def create_holding(conn, owner, *, platform_id, name, asset_type, symbol=None) -> dict:
    if irepo.get_platform(conn, platform_id) is None:
        raise NotFoundError(f"Platform {platform_id} not found.")
    name = (name or "").strip()
    if not name:
        raise ValidationError("Holding name is required.")
    if asset_type not in inv.ASSET_TYPES:
        raise ValidationError(f"asset_type must be one of: {', '.join(inv.ASSET_TYPES)}.")
    if irepo.holding_name_exists(conn, platform_id, name):
        raise ValidationError(f"This platform already has a holding named {name!r}.")
    symbol = (symbol or "").strip() or None
    return irepo.create_holding(conn, platform_account_id=platform_id, name=name, asset_type=asset_type,
                                symbol=symbol, now=utc_now_iso())


def _holding(conn, holding_id) -> dict:
    h = irepo.get_holding(conn, holding_id)
    if h is None:
        raise NotFoundError(f"Holding {holding_id} not found.")
    return h


def _accounts_for(conn, holding) -> tuple[dict, dict]:
    platform = irepo.get_platform(conn, holding["platform_account_id"])
    cash = repo.get_account(conn, platform["account_id"])
    held = repo.get_account(conn, platform["holdings_account_id"])
    if not cash["is_active"]:
        raise ValidationError(f"{cash['name']} is inactive.")
    return cash, held


def _category(conn, name, category_type, currency) -> dict:
    found = irepo.find_account(conn, category_type, name)
    if found is None:
        return account_service.create_category(conn, name=name, category_type=category_type, currency_code=currency)
    if not found["is_active"]:
        repo.reactivate_account(conn, found["id"], utc_now_iso())
    return found


def _when(owner, date_str) -> tuple[str, str]:
    """(UTC timestamp for the entry, local 'YYYY-MM-DD')."""
    entry_date = parse_local_to_utc_iso(date_str, owner["timezone"]) if date_str else utc_now_iso()
    return entry_date, utc_iso_to_local_date(entry_date, owner["timezone"])


# --------------------------------------------------------------------------- #
# buy and sell
# --------------------------------------------------------------------------- #

def buy(conn, owner, holding_id, *, units, amount, date_str=None, note=None) -> dict:
    holding = _holding(conn, holding_id)
    cash, held = _accounts_for(conn, holding)
    units_micro = inv.parse_scaled(units, "Units")
    money = Money.from_major_units(amount, cash["currency_code"])
    if money.points <= 0:
        raise ValidationError("Amount must be greater than zero.")
    available, _ = account_service.get_balance(conn, cash["id"])
    if money.points > available:
        raise ValidationError(
            f"{cash['name']} holds {Money(max(available, 0), cash['currency_code'])}; add money to it with a "
            f"transfer before buying for {money}.")
    entry_date, acquired_on = _when(owner, date_str)
    intent = transfer_strategy.build_transfer(
        from_account_id=cash["id"], to_account_id=held["id"], amount=money,
        description=f"Buy {holding['name']}", entry_date=entry_date, memo=note)
    entry = ledger_service.post(conn, intent)
    return irepo.create_lot(conn, holding_id=holding_id, buy_entry_id=entry["id"], acquired_on=acquired_on,
                            units_micro=units_micro, cost_points=money.points, now=utc_now_iso())


def sell(conn, owner, holding_id, *, units, amount, date_str=None, note=None) -> dict:
    holding = _holding(conn, holding_id)
    cash, held = _accounts_for(conn, holding)
    units_micro = inv.parse_scaled(units, "Units")
    proceeds = Money.from_major_units(amount, cash["currency_code"], allow_zero=True)
    entry_date, sold_on = _when(owner, date_str)

    lots = [inv.OpenLot(l["id"], l["acquired_on"], l["remaining_units_micro"], l["remaining_cost_points"])
            for l in irepo.list_lots(conn, holding_id, open_only=True)]
    takes = inv.consume_fifo(lots, units_micro)
    if any(t.acquired_on > sold_on for t in takes):
        raise ValidationError("You cannot sell units before the day they were bought.")
    cost = sum(t.cost for t in takes)
    if cost <= 0:
        raise ValidationError("That quantity is too small to sell.")

    transfer = ledger_service.post(conn, transfer_strategy.build_transfer(
        from_account_id=held["id"], to_account_id=cash["id"], amount=Money(cost, cash["currency_code"]),
        description=f"Sell {holding['name']}", entry_date=entry_date, memo=note))

    gain = proceeds.points - cost
    gain_entry_id = None
    if gain != 0:
        currency = cash["currency_code"]
        if gain > 0:
            category = _category(conn, GAINS_CATEGORY, AccountType.INCOME.value, currency)
            intent = simple_strategy.build_income(
                real_account_id=cash["id"], income_account_id=category["id"], amount=Money(gain, currency),
                description=f"Gain on {holding['name']}", entry_date=entry_date, memo=note)
        else:
            category = _category(conn, LOSSES_CATEGORY, AccountType.EXPENSE.value, currency)
            intent = simple_strategy.build_expense(
                real_account_id=cash["id"], expense_account_id=category["id"], amount=Money(-gain, currency),
                description=f"Loss on {holding['name']}", entry_date=entry_date, memo=note)
        gain_entry_id = ledger_service.post(conn, intent)["id"]

    sale = irepo.create_sale(conn, holding_id=holding_id, transfer_entry_id=transfer["id"],
                             gain_entry_id=gain_entry_id, sold_on=sold_on, units_micro=units_micro,
                             proceeds_points=proceeds.points, cost_points=cost, now=utc_now_iso())
    by_id = {l["id"]: l for l in irepo.list_lots(conn, holding_id)}
    for t in takes:
        lot = by_id[t.lot_id]
        irepo.set_lot_remaining(conn, t.lot_id, units_micro=lot["remaining_units_micro"] - t.units,
                                cost_points=lot["remaining_cost_points"] - t.cost)
        irepo.create_sale_lot(conn, sale_id=sale["id"], lot_id=t.lot_id, units_micro=t.units, cost_points=t.cost)
    return sale


def _require_direct(owner) -> None:
    if owner["ledger_mode"] != LedgerMode.DIRECT.value:
        raise ConflictError("Undoing an investment entry is only available in DIRECT ledger mode.")


def delete_buy(conn, owner, lot_id) -> None:
    _require_direct(owner)
    lot = irepo.get_lot(conn, lot_id)
    if lot is None:
        raise NotFoundError(f"Buy {lot_id} not found.")
    if irepo.lot_has_sales(conn, lot_id) or lot["remaining_units_micro"] != lot["units_micro"]:
        raise ConflictError("Some of these units were sold. Delete the sale first.")
    irepo.delete_lot(conn, lot_id)
    repo.hard_delete_journal_entry(conn, lot["buy_entry_id"])


def delete_sale(conn, owner, sale_id) -> None:
    _require_direct(owner)
    sale = irepo.get_sale(conn, sale_id)
    if sale is None:
        raise NotFoundError(f"Sale {sale_id} not found.")
    for part in irepo.sale_lots(conn, sale_id):
        lot = irepo.get_lot(conn, part["lot_id"])
        irepo.set_lot_remaining(conn, lot["id"], units_micro=lot["remaining_units_micro"] + part["units_micro"],
                                cost_points=lot["remaining_cost_points"] + part["cost_points"])
    irepo.delete_sale(conn, sale_id)
    repo.hard_delete_journal_entry(conn, sale["transfer_entry_id"])
    if sale["gain_entry_id"] is not None:
        repo.hard_delete_journal_entry(conn, sale["gain_entry_id"])


# --------------------------------------------------------------------------- #
# prices
# --------------------------------------------------------------------------- #

def set_price(conn, owner, holding_id, *, price, date_str=None) -> dict:
    _holding(conn, holding_id)
    price_micro = inv.parse_scaled(price, "Price")
    today = local_today(owner["timezone"])
    day = date_str or today
    try:
        parsed = _date.fromisoformat(day)
    except ValueError:
        raise ValidationError("date must look like 2026-03-31.") from None
    if day > today:
        raise ValidationError("A price cannot be dated in the future.")
    return irepo.upsert_price(conn, holding_id=holding_id, price_date=parsed.isoformat(),
                              price_micro=price_micro, now=utc_now_iso())


# --------------------------------------------------------------------------- #
# the numbers
# --------------------------------------------------------------------------- #

def _holding_numbers(conn, holding, today) -> dict:
    lots = irepo.list_lots(conn, holding["id"])
    sales = irepo.list_sales(conn, holding["id"])
    units_held = sum(l["remaining_units_micro"] for l in lots)
    cost_held = sum(l["remaining_cost_points"] for l in lots)
    latest = irepo.latest_price(conn, holding["id"])
    priced = latest is not None
    if units_held == 0:
        value, price_micro = 0, latest["price_micro"] if priced else None
    elif priced:
        value, price_micro = inv.value_points(units_held, latest["price_micro"]), latest["price_micro"]
    else:
        value, price_micro = cost_held, inv.price_micro_from_cost(units_held, cost_held)
    flows = [(l["acquired_on"], -l["cost_points"]) for l in lots]
    flows += [(s["sold_on"], s["proceeds_points"]) for s in sales]
    if units_held > 0:
        flows.append((today, value))
    return {
        "units_micro": units_held, "cost_held": cost_held, "value": value, "price_micro": price_micro,
        "price_date": latest["price_date"] if priced else None, "priced": priced or units_held == 0,
        "invested": sum(l["cost_points"] for l in lots),
        "realised": sum(s["proceeds_points"] - s["cost_points"] for s in sales),
        "unrealised": value - cost_held, "flows": flows,
        "xirr": inv.xirr(flows, today) if (priced or units_held == 0) else None,
    }


def _combine(rows: list[dict], today) -> dict:
    flows = [f for r in rows for f in r["flows"]]
    unpriced = any(not r["priced"] for r in rows)
    return {
        "cost_held": sum(r["cost_held"] for r in rows), "value": sum(r["value"] for r in rows),
        "invested": sum(r["invested"] for r in rows), "realised": sum(r["realised"] for r in rows),
        "unrealised": sum(r["unrealised"] for r in rows), "flows": flows, "priced": not unpriced,
        "xirr": None if unpriced else inv.xirr(flows, today),
    }


def summary(conn, owner) -> dict:
    today = local_today(owner["timezone"])
    currency = owner["home_currency_code"]
    platforms, all_rows = [], []
    for p in irepo.list_platforms(conn):
        holdings = []
        for h in irepo.list_holdings(conn, p["account_id"]):
            numbers = _holding_numbers(conn, h, today)
            holdings.append({**h, **numbers})
        cash, _ = account_service.get_balance(conn, p["account_id"])
        combined = _combine(holdings, today)
        platforms.append({"account_id": p["account_id"], "holdings_account_id": p["holdings_account_id"],
                          "name": p["name"], "cash": cash, "holdings": holdings, **combined})
        all_rows.extend(holdings)
    totals = _combine(all_rows, today)
    totals["cash"] = sum(p["cash"] for p in platforms)
    return {"currency": currency, "platforms": platforms, "totals": totals}


def holding_detail(conn, owner, holding_id) -> dict:
    holding = _holding(conn, holding_id)
    today = local_today(owner["timezone"])
    numbers = _holding_numbers(conn, holding, today)
    sales = []
    for s in irepo.list_sales(conn, holding_id):
        parts = irepo.sale_lots(conn, s["id"])
        sales.append({**s, "gain": s["proceeds_points"] - s["cost_points"],
                      "parts": [{**p, "long_term": inv.is_long_term(p["acquired_on"], s["sold_on"])} for p in parts]})
    return {"holding": {**holding, **numbers}, "lots": irepo.list_lots(conn, holding_id), "sales": sales,
            "prices": irepo.list_prices(conn, holding_id)}
