"""Investments end to end: platforms, buys, FIFO sells, prices, returns, locks and undo."""
import pytest

from tests.support.sample_data import OPENING_BALANCE_POINTS as OPEN


def net_worth(world):
    return next(r for r in world.api.get("/reports/net-worth").json() if r["currency"] == "INR")["netWorth"]["points"]


@pytest.fixture()
def zerodha(world):
    """A platform funded with 20,000.00 from the bank, holding one mutual fund."""
    platform = world.api.post("/investments/platforms", json={"name": "Zerodha"})
    assert platform.status_code == 201, platform.text
    pid = platform.json()["id"]
    world.transfer(src="bank", dst="wallet", amount="1")  # unrelated entry, keeps ids honest
    r = world.api.post("/transfers", json={"from_account_id": world.acct["bank"], "to_account_id": pid, "amount": "20000.00"})
    assert r.status_code == 201, r.text
    h = world.api.post("/investments/holdings", json={"platform_id": pid, "name": "Index Fund", "asset_type": "mutual_fund"})
    assert h.status_code == 201, h.text
    return {"platform": pid, "holding": h.json()["id"]}


def buy(world, z, units, amount, date="2025-01-10"):
    r = world.api.post(f"/investments/holdings/{z['holding']}/buy", json={"units": units, "amount": amount, "date": date})
    assert r.status_code == 201, r.text
    return r.json()


def sell(world, z, units, amount, date=None):
    """Sells today unless a date is given (the reports default to the current month)."""
    body = {"units": units, "amount": amount, **({"date": date} if date else {})}
    return world.api.post(f"/investments/holdings/{z['holding']}/sell", json=body)


def summary(world):
    r = world.api.get("/investments")
    assert r.status_code == 200, r.text
    return r.json()


def test_a_buy_moves_cash_into_holdings_and_leaves_net_worth_alone(world, zerodha):
    before = net_worth(world)
    buy(world, zerodha, "100", "5000.00")
    assert world.balance("bank") == OPEN - 2_000_100 and net_worth(world) == before
    p = summary(world)["platforms"][0]
    assert p["cash"]["points"] == 1_500_000
    h = p["holdings"][0]
    assert (h["units"], h["costHeld"]["points"], h["priced"]) == ("100", 500_000, False)
    assert h["value"]["points"] == 500_000 and h["price"] == "50"          # unpriced: valued at cost


def test_holdings_accounts_stay_out_of_the_account_list(world, zerodha):
    names = [a["name"] for a in world.api.get("/accounts").json()]
    assert "Zerodha" in names and "Zerodha (holdings)" not in names


def test_cannot_buy_more_than_the_platform_holds(world, zerodha):
    r = world.api.post(f"/investments/holdings/{zerodha['holding']}/buy", json={"units": "1", "amount": "20000.01"})
    assert r.status_code == 422 and "transfer" in r.json()["detail"]


def test_sell_with_a_gain_uses_fifo_and_books_income(world, zerodha):
    buy(world, zerodha, "10", "1000.00", "2025-01-10")     # 100 each
    buy(world, zerodha, "10", "2000.00", "2025-02-10")     # 200 each
    r = sell(world, zerodha, "15", "3000.00")              # uses all of lot 1 and half of lot 2
    assert r.status_code == 201, r.text
    # cost taken = 1000 + 1000 = 2000; proceeds 3000; gain 1000
    h = summary(world)["platforms"][0]["holdings"][0]
    assert h["units"] == "5" and h["costHeld"]["points"] == 100_000 and h["realised"]["points"] == 100_000
    detail = world.api.get(f"/investments/holdings/{zerodha['holding']}").json()
    assert [l["remainingUnits"] for l in detail["lots"]] == ["0", "5"]
    sale = detail["sales"][0]
    assert sale["gain"]["points"] == 100_000 and [p["units"] for p in sale["parts"]] == ["10", "5"]
    # cash: 20,000 - 3,000 spent + 3,000 received
    assert summary(world)["platforms"][0]["cash"]["points"] == 2_000_000 - 300_000 + 300_000
    income = {r["categoryName"]: r["total"]["points"] for r in world.api.get("/reports/income").json()}
    assert income.get("Investment gains") == 100_000


def test_sell_with_a_loss_books_an_expense(world, zerodha):
    buy(world, zerodha, "10", "1000.00")
    assert sell(world, zerodha, "10", "700.00").status_code == 201
    spending = {r["categoryName"]: r["total"]["points"] for r in world.api.get("/reports/spending").json()}
    assert spending.get("Investment losses") == 30_000
    assert summary(world)["platforms"][0]["holdings"][0]["realised"]["points"] == -30_000


def test_cannot_sell_more_than_held_or_before_buying(world, zerodha):
    buy(world, zerodha, "10", "1000.00", "2025-03-01")
    r = sell(world, zerodha, "11", "1000.00")
    assert r.status_code == 422 and "only hold 10" in r.json()["detail"]
    r = sell(world, zerodha, "1", "100.00", "2025-02-01")
    assert r.status_code == 422 and "before the day" in r.json()["detail"]


def test_a_price_gives_value_unrealised_gain_and_xirr(world, zerodha):
    buy(world, zerodha, "10", "1000.00", "2024-01-01")
    r = world.api.post(f"/investments/holdings/{zerodha['holding']}/prices", json={"price": "150"})
    assert r.status_code == 201, r.text
    h = summary(world)["platforms"][0]["holdings"][0]
    assert h["priced"] and h["value"]["points"] == 150_000 and h["unrealised"]["points"] == 50_000
    assert h["xirr"] is not None and 0.1 < h["xirr"] < 0.3         # +50 % over ~2.8 years
    assert summary(world)["totals"]["xirr"] == pytest.approx(h["xirr"])


def test_prices_keep_their_history_and_refuse_the_future(world, zerodha):
    buy(world, zerodha, "10", "1000.00")
    path = f"/investments/holdings/{zerodha['holding']}/prices"
    assert world.api.post(path, json={"price": "110", "date": "2025-03-01"}).status_code == 201
    assert world.api.post(path, json={"price": "120", "date": "2025-04-01"}).status_code == 201
    assert world.api.post(path, json={"price": "125", "date": "2025-04-01"}).status_code == 201   # same day replaces
    assert world.api.post(path, json={"price": "130", "date": "2999-01-01"}).status_code == 422
    prices = world.api.get(f"/investments/holdings/{zerodha['holding']}").json()["prices"]
    assert [(p["priceDate"], p["price"]) for p in prices] == [("2025-04-01", "125"), ("2025-03-01", "110")]


def test_buy_and_sell_entries_cannot_be_edited_or_deleted_as_ordinary_entries(world, zerodha):
    lot = buy(world, zerodha, "10", "1000.00")
    entry = lot["buyEntryId"]
    assert world.api.patch(f"/transfers/{entry}", json={"amount": "5"}).status_code == 409
    assert world.api.delete(f"/transfers/{entry}").status_code == 409
    assert sell(world, zerodha, "5", "900.00").status_code == 201
    detail = world.api.get(f"/investments/holdings/{zerodha['holding']}").json()
    assert detail["sales"]


def test_undoing_a_sale_gives_the_units_back_and_then_the_buy_can_go(world, zerodha):
    before = net_worth(world)
    lot = buy(world, zerodha, "10", "1000.00")
    sell(world, zerodha, "4", "600.00")
    detail = world.api.get(f"/investments/holdings/{zerodha['holding']}").json()
    assert world.api.delete(f"/investments/lots/{lot['id']}").status_code == 409     # part sold
    assert world.api.delete(f"/investments/sales/{detail['sales'][0]['id']}").status_code == 200
    h = summary(world)["platforms"][0]["holdings"][0]
    assert (h["units"], h["costHeld"]["points"], h["realised"]["points"]) == ("10", 100_000, 0)
    assert world.api.delete(f"/investments/lots/{lot['id']}").status_code == 200
    assert summary(world)["platforms"][0]["cash"]["points"] == 2_000_000
    assert net_worth(world) == before


def test_undo_is_refused_in_strict_mode(world, zerodha):
    lot = buy(world, zerodha, "10", "1000.00")
    world.set_mode("STRICT")
    assert world.api.delete(f"/investments/lots/{lot['id']}").status_code == 409


def test_validation(world, zerodha):
    base = f"/investments/holdings/{zerodha['holding']}"
    assert world.api.post(base + "/buy", json={"units": "0", "amount": "10"}).status_code == 422
    assert world.api.post(base + "/buy", json={"units": "1.1234567", "amount": "10"}).status_code == 422
    assert world.api.post(base + "/buy", json={"units": "1", "amount": "0"}).status_code == 422
    assert world.api.post("/investments/platforms", json={"name": "Zerodha"}).status_code == 422
    assert world.api.post("/investments/holdings", json={"platform_id": zerodha["platform"], "name": "index fund", "asset_type": "stock"}).status_code == 422
    assert world.api.post("/investments/holdings", json={"platform_id": zerodha["platform"], "name": "X", "asset_type": "bond"}).status_code == 422
    assert world.api.get("/investments/holdings/999").status_code == 404
    assert world.api.delete("/investments/lots/999").status_code == 404


def test_totals_add_up_across_platforms(world, zerodha):
    buy(world, zerodha, "10", "1000.00")
    other = world.api.post("/investments/platforms", json={"name": "Groww"}).json()["id"]
    world.api.post("/transfers", json={"from_account_id": world.acct["bank"], "to_account_id": other, "amount": "500.00"})
    h2 = world.api.post("/investments/holdings", json={"platform_id": other, "name": "Gold", "asset_type": "gold"}).json()["id"]
    world.api.post(f"/investments/holdings/{h2}/buy", json={"units": "1.5", "amount": "400.00", "date": "2025-01-10"})
    data = summary(world)
    assert data["totals"]["costHeld"]["points"] == 100_000 + 40_000
    assert data["cash"]["points"] == 1_900_000 + 10_000
    assert [p["name"] for p in data["platforms"]] == ["Zerodha", "Groww"]
