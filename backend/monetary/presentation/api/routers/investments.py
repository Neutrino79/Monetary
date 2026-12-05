from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from monetary.application import investment_service as svc
from monetary.config import API_PREFIX
from monetary.domain.investments import format_scaled
from monetary.presentation.api.deps import DB, get_current_owner
from monetary.presentation.api.schemas.common import MessageOut
from monetary.presentation.api.schemas.converters import money_out
from monetary.presentation.api.schemas.investments import (
    HoldingCreate, HoldingDetailOut, HoldingOut, InvestmentsOut, LotOut, PlatformCreate, PlatformOut,
    PriceIn, PriceOut, Returns, SaleOut, SalePartOut, TradeIn,
)

router = APIRouter(prefix=f"{API_PREFIX}/investments", tags=["investments"])


def _price(price_micro: int | None) -> str | None:
    return None if price_micro is None else format_scaled(price_micro)  # same millionths scale as units


def _returns(row: dict, cur: str) -> dict:
    return {"cost_held": money_out(row["cost_held"], cur), "value": money_out(row["value"], cur),
            "invested": money_out(row["invested"], cur), "realised": money_out(row["realised"], cur),
            "unrealised": money_out(row["unrealised"], cur), "priced": row["priced"], "xirr": row["xirr"]}


def _holding_out(h: dict, cur: str) -> HoldingOut:
    return HoldingOut(
        id=h["id"], platform_id=h["platform_account_id"], name=h["name"], asset_type=h["asset_type"],
        symbol=h["symbol"], units=format_scaled(h["units_micro"]), price=_price(h["price_micro"]),
        price_date=h["price_date"], is_active=bool(h["is_active"]), **_returns(h, cur))


@router.get("", response_model=InvestmentsOut)
def investments(conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    data = svc.summary(conn, owner)
    cur = data["currency"]
    platforms = [PlatformOut(id=p["account_id"], name=p["name"], cash=money_out(p["cash"], cur),
                             holdings=[_holding_out(h, cur) for h in p["holdings"]], **_returns(p, cur))
                 for p in data["platforms"]]
    return InvestmentsOut(currency=cur, totals=Returns(**_returns(data["totals"], cur)),
                          cash=money_out(data["totals"]["cash"], cur), platforms=platforms)


@router.post("/platforms", status_code=201)
def create_platform(payload: PlatformCreate, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    account = svc.create_platform(conn, owner, name=payload.name)
    return {"id": account["id"], "name": account["name"]}


@router.post("/holdings", status_code=201)
def create_holding(payload: HoldingCreate, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    h = svc.create_holding(conn, owner, platform_id=payload.platform_id, name=payload.name,
                           asset_type=payload.asset_type, symbol=payload.symbol)
    return {"id": h["id"], "name": h["name"]}


@router.get("/holdings/{holding_id}", response_model=HoldingDetailOut)
def holding_detail(holding_id: int, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    d = svc.holding_detail(conn, owner, holding_id)
    cur = owner["home_currency_code"]
    return HoldingDetailOut(
        holding=_holding_out(d["holding"], cur),
        lots=[LotOut(id=l["id"], acquired_on=l["acquired_on"], units=format_scaled(l["units_micro"]),
                     cost=money_out(l["cost_points"], cur), remaining_units=format_scaled(l["remaining_units_micro"]),
                     remaining_cost=money_out(l["remaining_cost_points"], cur), buy_entry_id=l["buy_entry_id"])
              for l in d["lots"]],
        sales=[SaleOut(id=s["id"], sold_on=s["sold_on"], units=format_scaled(s["units_micro"]),
                       proceeds=money_out(s["proceeds_points"], cur), cost=money_out(s["cost_points"], cur),
                       gain=money_out(s["gain"], cur),
                       parts=[SalePartOut(lot_id=p["lot_id"], acquired_on=p["acquired_on"],
                                          units=format_scaled(p["units_micro"]), cost=money_out(p["cost_points"], cur),
                                          long_term=p["long_term"]) for p in s["parts"]])
               for s in d["sales"]],
        prices=[PriceOut(price_date=p["price_date"], price=_price(p["price_micro"])) for p in d["prices"]])


@router.post("/holdings/{holding_id}/buy", response_model=LotOut, status_code=201)
def buy(holding_id: int, payload: TradeIn, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    l = svc.buy(conn, owner, holding_id, units=payload.units, amount=payload.amount, date_str=payload.date, note=payload.note)
    cur = owner["home_currency_code"]
    return LotOut(id=l["id"], acquired_on=l["acquired_on"], units=format_scaled(l["units_micro"]),
                  cost=money_out(l["cost_points"], cur), remaining_units=format_scaled(l["remaining_units_micro"]),
                  remaining_cost=money_out(l["remaining_cost_points"], cur), buy_entry_id=l["buy_entry_id"])


@router.post("/holdings/{holding_id}/sell", response_model=MessageOut, status_code=201)
def sell(holding_id: int, payload: TradeIn, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    sale = svc.sell(conn, owner, holding_id, units=payload.units, amount=payload.amount, date_str=payload.date, note=payload.note)
    return MessageOut(detail=f"Sale {sale['id']} recorded.")


@router.post("/holdings/{holding_id}/prices", response_model=PriceOut, status_code=201)
def set_price(holding_id: int, payload: PriceIn, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    p = svc.set_price(conn, owner, holding_id, price=payload.price, date_str=payload.date)
    return PriceOut(price_date=p["price_date"], price=_price(p["price_micro"]))


@router.delete("/lots/{lot_id}", response_model=MessageOut)
def delete_buy(lot_id: int, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    svc.delete_buy(conn, owner, lot_id)
    return MessageOut(detail=f"Buy {lot_id} deleted.")


@router.delete("/sales/{sale_id}", response_model=MessageOut)
def delete_sale(sale_id: int, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    svc.delete_sale(conn, owner, sale_id)
    return MessageOut(detail=f"Sale {sale_id} deleted.")
