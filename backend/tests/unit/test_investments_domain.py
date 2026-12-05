import pytest

from monetary.domain import investments as inv
from monetary.domain.exceptions import ValidationError


def test_units_round_trip_and_validation():
    assert inv.parse_scaled("12.5", "Units") == 12_500_000
    assert inv.parse_scaled("0.000001", "Units") == 1
    assert inv.format_scaled(12_500_000) == "12.5" and inv.format_scaled(3_000_000) == "3"
    for bad in ("0", "-1", "1.2345678", "1e3", "abc", "", "1,5"):
        with pytest.raises(ValidationError):
            inv.parse_scaled(bad, "Units")


def test_value_and_average_price_round_half_up():
    assert inv.value_points(10_000_000, 101_500_000) == 101_500          # 10 x 101.50 = 1015.00
    assert inv.value_points(3_333_333, 10_000_000) == 3_333              # 33.33333 -> 33.33
    assert inv.value_points(1, 5_000_000) == 0
    assert inv.price_micro_from_cost(4_000_000, 10_000) == 25_000_000    # 100.00 / 4 = 25.00


def lot(i, day, units, cost):
    return inv.OpenLot(i, day, units, cost)


def test_fifo_uses_oldest_lot_first_and_costs_add_up():
    lots = [lot(2, "2025-03-01", 10_000_000, 2_000), lot(1, "2025-01-01", 10_000_000, 1_000)]
    takes = inv.consume_fifo(lots, 15_000_000)
    assert [(t.lot_id, t.units, t.cost, t.lot_emptied) for t in takes] == [
        (1, 10_000_000, 1_000, True), (2, 5_000_000, 1_000, False)]


def test_fifo_partial_lot_then_the_rest_takes_exactly_the_remaining_cost():
    lots = [lot(1, "2025-01-01", 3_000_000, 1_000)]
    first = inv.consume_fifo(lots, 1_000_000)[0]
    assert first.cost == 333 and not first.lot_emptied
    rest = inv.consume_fifo([lot(1, "2025-01-01", 2_000_000, 1_000 - first.cost)], 2_000_000)[0]
    assert rest.cost == 667 and first.cost + rest.cost == 1_000


def test_fifo_refuses_to_sell_more_than_held():
    with pytest.raises(ValidationError, match="only hold 1 units"):
        inv.consume_fifo([lot(1, "2025-01-01", 1_000_000, 100)], 2_000_000)


def test_long_term_needs_more_than_a_year():
    assert not inv.is_long_term("2025-01-01", "2026-01-01")
    assert inv.is_long_term("2025-01-01", "2026-01-02")


def test_xirr_matches_a_known_answer():
    # 1000 in, 1100 back exactly one year later: 10 %
    assert inv.xirr([("2025-01-01", -100_000), ("2026-01-01", 110_000)], "2026-01-01") == pytest.approx(0.10, abs=1e-4)
    # a loss
    assert inv.xirr([("2025-01-01", -100_000), ("2026-01-01", 80_000)], "2026-01-01") == pytest.approx(-0.20, abs=1e-4)


def test_xirr_with_a_monthly_sip():
    flows = [(f"2025-{m:02d}-01", -10_000) for m in range(1, 13)] + [("2026-01-01", 130_000)]
    rate = inv.xirr(flows, "2026-01-01")
    # 120,000 paid in over the year, 130,000 at the end: about 8 % over an average 0.54 years
    assert rate == pytest.approx(0.1567, abs=1e-3)
    from datetime import date
    first = date(2025, 1, 1)
    npv = sum(p / (1 + rate) ** ((date.fromisoformat(d) - first).days / 365) for d, p in flows)
    assert abs(npv) < 1e-3


@pytest.mark.parametrize("flows", [
    [("2025-01-01", -100)],                                   # nothing back
    [("2025-01-01", 100)],                                    # nothing in
    [("2025-01-01", -100), ("2025-01-10", 110)],              # shorter than 30 days
    [],
])
def test_xirr_is_none_when_it_means_nothing(flows):
    assert inv.xirr(flows, "2025-02-01") is None
