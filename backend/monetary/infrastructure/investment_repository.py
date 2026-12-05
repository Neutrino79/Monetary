"""SQL for investments: platforms, holdings, buy lots, sales and price history (docs/INVESTMENTS.md).
All amounts are integers: money in points, units in millionths, prices in millionths of a major unit."""

from __future__ import annotations

from typing import Any, Iterable, Optional


def _row(r) -> Optional[dict]:
    return dict(r) if r is not None else None


def _rows(rs: Iterable) -> list[dict]:
    return [dict(r) for r in rs]


# --- platforms ------------------------------------------------------------- #

def create_platform(conn, *, account_id, holdings_account_id, now) -> dict:
    conn.execute(
        "INSERT INTO investment_platform (account_id, holdings_account_id, created_at) VALUES (?, ?, ?)",
        (account_id, holdings_account_id, now),
    )
    return get_platform(conn, account_id)


def get_platform(conn, account_id) -> Optional[dict]:
    return _row(conn.execute("SELECT * FROM investment_platform WHERE account_id = ?", (account_id,)).fetchone())


def list_platforms(conn, include_inactive=False) -> list[dict]:
    q = ("SELECT p.*, a.name, a.currency_code, a.is_active FROM investment_platform p "
         "JOIN account a ON a.id = p.account_id")
    if not include_inactive:
        q += " WHERE a.is_active = 1"
    return _rows(conn.execute(q + " ORDER BY p.account_id").fetchall())


def find_account(conn, account_type, name) -> Optional[dict]:
    return _row(conn.execute(
        "SELECT * FROM account WHERE account_type = ? AND LOWER(name) = LOWER(?)", (account_type, name)).fetchone())


# --- holdings -------------------------------------------------------------- #

def create_holding(conn, *, platform_account_id, name, asset_type, symbol, now) -> dict:
    cur = conn.execute(
        "INSERT INTO holding (platform_account_id, name, asset_type, symbol, is_active, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, 1, ?, ?)", (platform_account_id, name, asset_type, symbol, now, now))
    return get_holding(conn, cur.lastrowid)


def get_holding(conn, holding_id) -> Optional[dict]:
    return _row(conn.execute("SELECT * FROM holding WHERE id = ?", (holding_id,)).fetchone())


def holding_name_exists(conn, platform_account_id, name) -> bool:
    return conn.execute(
        "SELECT 1 FROM holding WHERE platform_account_id = ? AND LOWER(name) = LOWER(?)",
        (platform_account_id, name)).fetchone() is not None


def list_holdings(conn, platform_account_id=None, include_inactive=False) -> list[dict]:
    q = "SELECT * FROM holding WHERE 1=1"
    params: list[Any] = []
    if platform_account_id is not None:
        q += " AND platform_account_id = ?"
        params.append(platform_account_id)
    if not include_inactive:
        q += " AND is_active = 1"
    return _rows(conn.execute(q + " ORDER BY platform_account_id, name COLLATE NOCASE", params).fetchall())


# --- lots ------------------------------------------------------------------ #

def create_lot(conn, *, holding_id, buy_entry_id, acquired_on, units_micro, cost_points, now) -> dict:
    cur = conn.execute(
        "INSERT INTO lot (holding_id, buy_entry_id, acquired_on, units_micro, cost_points, "
        "remaining_units_micro, remaining_cost_points, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (holding_id, buy_entry_id, acquired_on, units_micro, cost_points, units_micro, cost_points, now))
    return get_lot(conn, cur.lastrowid)


def get_lot(conn, lot_id) -> Optional[dict]:
    return _row(conn.execute("SELECT * FROM lot WHERE id = ?", (lot_id,)).fetchone())


def list_lots(conn, holding_id=None, open_only=False) -> list[dict]:
    q = "SELECT * FROM lot WHERE 1=1"
    params: list[Any] = []
    if holding_id is not None:
        q += " AND holding_id = ?"
        params.append(holding_id)
    if open_only:
        q += " AND remaining_units_micro > 0"
    return _rows(conn.execute(q + " ORDER BY acquired_on, id", params).fetchall())


def set_lot_remaining(conn, lot_id, *, units_micro, cost_points) -> None:
    conn.execute("UPDATE lot SET remaining_units_micro = ?, remaining_cost_points = ? WHERE id = ?",
                 (units_micro, cost_points, lot_id))


def delete_lot(conn, lot_id) -> None:
    conn.execute("DELETE FROM lot WHERE id = ?", (lot_id,))


# --- sales ----------------------------------------------------------------- #

def create_sale(conn, *, holding_id, transfer_entry_id, gain_entry_id, sold_on, units_micro,
                proceeds_points, cost_points, now) -> dict:
    cur = conn.execute(
        "INSERT INTO sale (holding_id, transfer_entry_id, gain_entry_id, sold_on, units_micro, "
        "proceeds_points, cost_points, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (holding_id, transfer_entry_id, gain_entry_id, sold_on, units_micro, proceeds_points, cost_points, now))
    return get_sale(conn, cur.lastrowid)


def get_sale(conn, sale_id) -> Optional[dict]:
    return _row(conn.execute("SELECT * FROM sale WHERE id = ?", (sale_id,)).fetchone())


def list_sales(conn, holding_id=None) -> list[dict]:
    q, params = "SELECT * FROM sale", []
    if holding_id is not None:
        q += " WHERE holding_id = ?"
        params.append(holding_id)
    return _rows(conn.execute(q + " ORDER BY sold_on, id", params).fetchall())


def create_sale_lot(conn, *, sale_id, lot_id, units_micro, cost_points) -> None:
    conn.execute("INSERT INTO sale_lot (sale_id, lot_id, units_micro, cost_points) VALUES (?, ?, ?, ?)",
                 (sale_id, lot_id, units_micro, cost_points))


def sale_lots(conn, sale_id) -> list[dict]:
    return _rows(conn.execute(
        "SELECT sl.*, l.acquired_on FROM sale_lot sl JOIN lot l ON l.id = sl.lot_id "
        "WHERE sl.sale_id = ? ORDER BY l.acquired_on, l.id", (sale_id,)).fetchall())


def lot_has_sales(conn, lot_id) -> bool:
    return conn.execute("SELECT 1 FROM sale_lot WHERE lot_id = ?", (lot_id,)).fetchone() is not None


def delete_sale(conn, sale_id) -> None:
    conn.execute("DELETE FROM sale_lot WHERE sale_id = ?", (sale_id,))
    conn.execute("DELETE FROM sale WHERE id = ?", (sale_id,))


# --- prices ---------------------------------------------------------------- #

def upsert_price(conn, *, holding_id, price_date, price_micro, now) -> dict:
    conn.execute(
        "INSERT INTO holding_price (holding_id, price_date, price_micro, created_at) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(holding_id, price_date) DO UPDATE SET price_micro = excluded.price_micro",
        (holding_id, price_date, price_micro, now))
    return _row(conn.execute("SELECT * FROM holding_price WHERE holding_id = ? AND price_date = ?",
                             (holding_id, price_date)).fetchone())


def list_prices(conn, holding_id) -> list[dict]:
    return _rows(conn.execute(
        "SELECT * FROM holding_price WHERE holding_id = ? ORDER BY price_date DESC", (holding_id,)).fetchall())


def latest_price(conn, holding_id) -> Optional[dict]:
    return _row(conn.execute(
        "SELECT * FROM holding_price WHERE holding_id = ? ORDER BY price_date DESC LIMIT 1", (holding_id,)).fetchone())


# --- guards ---------------------------------------------------------------- #

def entry_belongs_to_investment(conn, entry_id) -> bool:
    """True when a journal entry was created by a buy or a sale; those are changed from the Investments page."""
    return conn.execute(
        "SELECT 1 FROM lot WHERE buy_entry_id = ? UNION ALL "
        "SELECT 1 FROM sale WHERE transfer_entry_id = ? OR gain_entry_id = ? LIMIT 1",
        (entry_id, entry_id, entry_id)).fetchone() is not None
