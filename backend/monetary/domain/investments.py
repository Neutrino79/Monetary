"""Pure investment arithmetic: units and prices as exact integers, FIFO lot consumption, valuation and XIRR.

Nothing here touches the database or the project; it only does the sums, so it can be tested alone.

Scales:
- units are stored in millionths (`units_micro`): 12.5 units = 12_500_000.
- a price per unit is stored in millionths of a major unit (`price_micro`): 101.2345 = 101_234_500.
- money is the ledger's integer points (hundredths of a major unit).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

from monetary.domain.exceptions import ValidationError

UNITS_SCALE = 1_000_000
PRICE_SCALE = 1_000_000
ASSET_TYPES = ("stock", "mutual_fund", "gold", "fd")
LONG_TERM_DAYS = 365  # a lot held longer than this counts as long-term
MIN_XIRR_DAYS = 30

_DECIMAL_RE = re.compile(r"^\d{1,12}(\.\d{1,6})?$")


def parse_scaled(text: str, label: str) -> int:
    """'12.5' -> 12_500_000. At most 6 decimals, positive; floats and exponents are refused."""
    s = str(text).strip()
    if not _DECIMAL_RE.match(s):
        raise ValidationError(f"{label} must be a positive number with at most 6 decimals, e.g. '12.5'.")
    whole, _, frac = s.partition(".")
    value = int(whole) * UNITS_SCALE + int((frac + "000000")[:6])
    if value <= 0:
        raise ValidationError(f"{label} must be greater than zero.")
    return value


def format_scaled(value: int) -> str:
    """12_500_000 -> '12.5' (trailing zeros dropped)."""
    whole, frac = divmod(value, UNITS_SCALE)
    return f"{whole}.{frac:06d}".rstrip("0").rstrip(".")


def value_points(units_micro: int, price_micro: int) -> int:
    """Worth of `units_micro` units at `price_micro` per unit, in points, rounded half up."""
    num = units_micro * price_micro * 100
    den = UNITS_SCALE * PRICE_SCALE
    return (2 * num + den) // (2 * den)


def price_micro_from_cost(units_micro: int, cost_points: int) -> int:
    """Average price per unit implied by a total cost, in price_micro (rounded half up)."""
    num = cost_points * UNITS_SCALE * PRICE_SCALE // 100 * 2 + units_micro
    return num // (2 * units_micro)


def _prorate(total: int, part: int, whole: int) -> int:
    """total * part / whole, rounded half up."""
    return (2 * total * part + whole) // (2 * whole)


@dataclass(frozen=True)
class OpenLot:
    lot_id: int
    acquired_on: str          # 'YYYY-MM-DD'
    remaining_units: int      # micro
    remaining_cost: int       # points


@dataclass(frozen=True)
class Take:
    lot_id: int
    acquired_on: str
    units: int                # micro
    cost: int                 # points
    lot_emptied: bool


def consume_fifo(lots: list[OpenLot], units_micro: int) -> list[Take]:
    """Take `units_micro` from the oldest lots first. Raises when more is asked than is held.

    A partly used lot gives up `remaining_cost * units / remaining_units` (rounded); taking all that is
    left of a lot gives up all its remaining cost, so the costs of every lot always add up exactly."""
    held = sum(l.remaining_units for l in lots)
    if units_micro > held:
        raise ValidationError(f"You only hold {format_scaled(held)} units; cannot sell {format_scaled(units_micro)}.")
    takes: list[Take] = []
    left = units_micro
    for lot in sorted(lots, key=lambda l: (l.acquired_on, l.lot_id)):
        if left == 0:
            break
        if lot.remaining_units <= 0:
            continue
        units = min(left, lot.remaining_units)
        emptied = units == lot.remaining_units
        cost = lot.remaining_cost if emptied else _prorate(lot.remaining_cost, units, lot.remaining_units)
        takes.append(Take(lot.lot_id, lot.acquired_on, units, cost, emptied))
        left -= units
    return takes


def holding_period_days(acquired_on: str, sold_on: str) -> int:
    return (date.fromisoformat(sold_on) - date.fromisoformat(acquired_on)).days


def is_long_term(acquired_on: str, sold_on: str) -> bool:
    return holding_period_days(acquired_on, sold_on) > LONG_TERM_DAYS


def xirr(flows: list[tuple[str, int]], today: str) -> float | None:
    """Annualised rate for dated cash flows [('YYYY-MM-DD', points)], negative = money you put in.

    Returns None when it is not meaningful: no money in or no money out, the whole span shorter than
    MIN_XIRR_DAYS, or no rate solves it. Solved by bisection on the net present value, which is
    monotonic for the usual one-sided pattern of flows and cannot diverge like Newton's method."""
    cleaned = [(date.fromisoformat(d), p) for d, p in flows if p != 0]
    if not any(p < 0 for _, p in cleaned) or not any(p > 0 for _, p in cleaned):
        return None
    first = min(d for d, _ in cleaned)
    last = max(d for d, _ in cleaned)
    if (last - first).days < MIN_XIRR_DAYS:
        return None

    def npv(rate: float) -> float:
        return sum(p / (1.0 + rate) ** ((d - first).days / 365.0) for d, p in cleaned)

    low, high = -0.999999, 1.0
    f_low = npv(low)
    f_high = npv(high)
    grow = 0
    while f_low * f_high > 0 and grow < 60:  # widen the upper bound until the sign flips
        high *= 2
        f_high = npv(high)
        grow += 1
    if f_low * f_high > 0:
        return None
    for _ in range(200):
        mid = (low + high) / 2
        f_mid = npv(mid)
        if abs(f_mid) < 1e-7:
            return mid
        if f_low * f_mid <= 0:
            high, f_high = mid, f_mid
        else:
            low, f_low = mid, f_mid
    return (low + high) / 2
