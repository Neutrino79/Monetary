"""Settling bills in both directions in one go: the plan preview and the payment that creates the pairs
(matches) in the same transaction."""
from __future__ import annotations

import pytest


@pytest.fixture()
def both(world):
    """Rahul owes you 500 (dinner, oldest) and 200 (movie); you owe Rahul 100 (taxi)."""
    dinner = world.split(owner_share="500.00", shares=(("rahul", "500.00"),), title="Dinner")["entry"]["id"]
    movie = world.split(owner_share="200.00", shares=(("rahul", "200.00"),), title="Movie")["entry"]["id"]
    taxi = world.fronted(friend="rahul", amount="100.00", title="Taxi")["entry"]["id"]
    return world, dinner, movie, taxi


def plan(world, items, pairs=None):
    body = {"friendId": world.friend["rahul"], "items": items}
    if pairs is not None:
        body["pairs"] = pairs
    return world.api.post("/settlements/plan", json=body)


def bill(world, entry_id):
    return next(b for b in world.bills("rahul", open_only=False) if b["entryId"] == entry_id)


def test_plan_pairs_oldest_first_and_returns_the_net(both):
    world, dinner, movie, taxi = both
    r = plan(world, [{"billId": b} for b in (dinner, movie, taxi)])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["direction"] == "receive" and body["amountPoints"] == 60_000
    assert body["pairs"] == [{"owedToMeId": dinner, "owedByMeId": taxi, "amountPoints": 10_000}]
    assert {a["billId"]: a["amountPoints"] for a in body["allocations"]} == {dinner: 40_000, movie: 20_000}
    assert body["owedToMePoints"] == 70_000 and body["owedByMePoints"] == 10_000


def test_plan_pay_direction_and_none(both):
    world, dinner, _movie, taxi = both
    world.fronted(friend="rahul", amount="900.00", title="Trip")
    trip = world.bills("rahul")[-1]["entryId"]
    body = plan(world, [{"billId": dinner}, {"billId": trip}]).json()
    assert body["direction"] == "pay" and body["amountPoints"] == 40_000
    body = plan(world, [{"billId": dinner, "amount": "100.00"}, {"billId": taxi}]).json()
    assert body["direction"] == "none" and body["amountPoints"] == 0 and body["allocations"] == []


def test_plan_uses_given_pairs_and_rejects_bad_ones(both):
    world, dinner, movie, taxi = both
    items = [{"billId": b} for b in (dinner, movie, taxi)]
    pair = {"owedToMeId": movie, "owedByMeId": taxi, "amount": "100.00"}
    body = plan(world, items, [pair]).json()
    assert {a["billId"]: a["amountPoints"] for a in body["allocations"]} == {dinner: 50_000, movie: 10_000}
    assert plan(world, items, [{**pair, "owedByMeId": dinner}]).status_code == 422
    assert plan(world, items, [{**pair, "owedToMeId": 99999}]).status_code == 422
    assert plan(world, items, [{**pair, "amount": "150.00"}]).status_code == 409
    assert plan(world, items, []).status_code == 422          # no pairs: both directions left


def test_plan_validates_items(both):
    world, dinner, _movie, _taxi = both
    assert plan(world, [{"billId": dinner}, {"billId": dinner}]).status_code == 422
    assert plan(world, [{"billId": 99999}]).status_code == 422
    assert plan(world, [{"billId": dinner, "amount": "501.00"}]).status_code == 409
    assert plan(world, []).status_code == 422


def test_settle_with_matches_creates_pairs_and_pays_the_rest(both):
    world, dinner, movie, taxi = both
    bank = world.balance("bank")
    r = world.api.post("/settlements", json={
        "friendId": world.friend["rahul"], "accountId": world.acct["bank"],
        "allocations": [{"billId": dinner, "amount": "400.00"}, {"billId": movie, "amount": "200.00"}],
        "matches": [{"owedToMeId": dinner, "owedByMeId": taxi, "amount": "100.00"}]})
    assert r.status_code == 201, r.text
    assert world.balance("bank") == bank + 60_000
    assert bill(world, taxi)["status"] == "paid" and bill(world, dinner)["status"] == "paid"
    assert bill(world, dinner)["matched"]["points"] == 10_000 and bill(world, movie)["status"] == "paid"


def test_settle_with_matches_only_moves_no_money(both):
    world, dinner, _movie, taxi = both
    bank = world.balance("bank")
    r = world.api.post("/settlements", json={
        "friendId": world.friend["rahul"], "accountId": world.acct["bank"],
        "matches": [{"owedToMeId": dinner, "owedByMeId": taxi, "amount": "100.00"}]})
    assert r.status_code == 201, r.text
    assert r.json()["transactions"] == [] and world.balance("bank") == bank
    assert bill(world, taxi)["status"] == "paid"


def test_nothing_is_saved_when_the_payment_part_fails(both):
    world, dinner, _movie, taxi = both
    r = world.api.post("/settlements", json={
        "friendId": world.friend["rahul"], "accountId": world.acct["bank"],
        "allocations": [{"billId": dinner, "amount": "999.00"}],
        "matches": [{"owedToMeId": dinner, "owedByMeId": taxi, "amount": "100.00"}]})
    assert r.status_code == 409
    assert bill(world, taxi)["status"] == "unpaid" and bill(world, taxi)["matched"]["points"] == 0


def test_settle_needs_allocations_or_matches(both):
    world, *_ = both
    r = world.api.post("/settlements", json={"friendId": world.friend["rahul"], "accountId": world.acct["bank"]})
    assert r.status_code == 422
