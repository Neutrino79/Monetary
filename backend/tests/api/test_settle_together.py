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


def test_bills_say_which_account_a_split_was_paid_from_and_nothing_for_friend_paid(both):
    world, dinner, _movie, taxi = both
    assert bill(world, dinner)["paidFromAccountId"] == world.acct["bank"]
    assert bill(world, dinner)["paidFromAccountName"]
    assert bill(world, taxi)["paidFromAccountId"] is None and bill(world, taxi)["paidFromAccountName"] is None
    card = world.split(owner_share="50.00", shares=(("rahul", "50.00"),), account="wallet", title="Snacks")["entry"]["id"]
    assert bill(world, card)["paidFromAccountId"] == world.acct["wallet"]


# ------------------------------------------------------------- scenarios ---
def settle_together(world, items, pairs=None, account="bank", friend="rahul", **extra):
    """Plan, then record exactly what the plan says (the way the web form does)."""
    p = plan(world, items, pairs)
    assert p.status_code == 200, p.text
    p = p.json()
    body = {"friendId": world.friend[friend], "accountId": world.acct[account],
            "allocations": [{"billId": a["billId"], "amount": f"{a['amountPoints'] / 100:.2f}"} for a in p["allocations"]],
            "matches": [{"owedToMeId": m["owedToMeId"], "owedByMeId": m["owedByMeId"],
                         "amount": f"{m['amountPoints'] / 100:.2f}"} for m in p["pairs"]], **extra}
    return p, world.api.post("/settlements", json=body)


def test_together_settlement_moves_only_the_net_and_leaves_the_books_balanced(both):
    world, dinner, movie, taxi = both
    bank = world.balance("bank")
    p, r = settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)])
    assert r.status_code == 201, r.text
    assert world.balance("bank") == bank + p["amountPoints"] == bank + 60_000
    assert world.bills() == []                      # every chosen bill is fully covered
    assert world.friend_balance("rahul") == 0


def test_partial_amounts_and_custom_pairs_leave_exactly_what_was_not_chosen(both):
    world, dinner, movie, taxi = both
    items = [{"billId": dinner, "amount": "300.00"}, {"billId": movie}, {"billId": taxi, "amount": "60.00"}]
    pair = {"owedToMeId": movie, "owedByMeId": taxi, "amount": "60.00"}
    p, r = settle_together(world, items, [pair])
    assert r.status_code == 201, r.text
    assert bill(world, taxi)["remaining"]["points"] == 4_000 and bill(world, taxi)["status"] == "partial"
    assert bill(world, movie)["remaining"]["points"] == 0 and bill(world, movie)["matched"]["points"] == 6_000
    assert bill(world, dinner)["remaining"]["points"] == 20_000
    assert sum(b["remaining"]["points"] for b in world.bills() if b["direction"] == "they_owe_you") - \
        sum(b["remaining"]["points"] for b in world.bills() if b["direction"] == "you_owe_them") == world.friend_balance("rahul")


def test_the_pairs_made_with_a_payment_lock_until_the_payment_is_deleted(both):
    world, dinner, movie, taxi = both
    _, r = settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)])
    m = world.api.get(f"/friends/{world.friend['rahul']}/matches").json()
    assert len(m) == 1 and m[0]["locked"] is True
    blocked = world.api.delete(f"/matches/{m[0]['id']}")
    assert blocked.status_code == 409 and blocked.json()["error_type"] == "BillDependencyError"
    # Delete the payments that rest on the paired bills (Dinner's and, if it rests on Taxi, that one); then the pair is free.
    for t in r.json()["transactions"]:
        assert world.api.delete(f"/transactions/{t['id']}").status_code == 200
    assert world.api.get(f"/friends/{world.friend['rahul']}/matches").json()[0]["locked"] is False
    assert world.api.delete(f"/matches/{m[0]['id']}").status_code == 200           # no override needed any more
    assert {b["entryId"]: b["status"] for b in world.bills(open_only=False)} == {dinner: "unpaid", movie: "unpaid", taxi: "unpaid"}
    assert world.friend_balance("rahul") == 60_000


def test_a_failed_together_settlement_changes_nothing(both):
    world, dinner, movie, taxi = both
    bank = world.balance("bank")
    r = world.api.post("/settlements", json={
        "friendId": world.friend["rahul"], "accountId": world.acct["bank"], "date": "2000-01-01",
        "allocations": [{"billId": dinner, "amount": "400.00"}],
        "matches": [{"owedToMeId": dinner, "owedByMeId": taxi, "amount": "100.00"}]})
    assert r.status_code == 422                    # dated before the bill
    assert world.balance("bank") == bank
    assert all(b["matched"]["points"] == 0 and b["paid"]["points"] == 0 for b in world.bills(open_only=False))


def test_pairs_cannot_reach_other_friends_bills_or_the_same_direction(world):
    a = world.split(owner_share="100.00", shares=(("rahul", "100.00"),), title="A")["entry"]["id"]
    other = world.fronted(friend="priya", amount="40.00", title="Theirs")["entry"]["id"] if "priya" in world.friend else None
    taxi = world.fronted(friend="rahul", amount="40.00", title="T")["entry"]["id"]
    same = world.split(owner_share="100.00", shares=(("rahul", "100.00"),), title="B")["entry"]["id"]
    items = [{"billId": a}, {"billId": taxi}, {"billId": same}]
    swapped = {"owedToMeId": taxi, "owedByMeId": a, "amount": "10.00"}
    assert plan(world, items, [swapped]).status_code == 422
    assert plan(world, items, [{"owedToMeId": a, "owedByMeId": same, "amount": "10.00"}]).status_code == 422
    if other:
        assert plan(world, items + [{"billId": other}]).status_code == 422       # a bill with someone else


def test_odd_paise_add_up_exactly(world):
    ids = [world.split(owner_share="0.01", shares=(("rahul", a),), title=f"S{a}")["entry"]["id"] for a in ("33.34", "33.33", "33.33")]
    ids.append(world.fronted(friend="rahul", amount="10.01", title="F")["entry"]["id"])
    p, r = settle_together(world, [{"billId": i} for i in ids])
    assert r.status_code == 201, r.text
    assert p["amountPoints"] == 3334 + 3333 + 3333 - 1001 and p["direction"] == "receive"
    assert world.bills() == [] and world.friend_balance("rahul") == 0


def test_many_bills_each_way_in_one_settlement(world):
    ids = [world.split(owner_share="1.00", shares=(("rahul", f"{10 + i}.00"),), title=f"S{i}")["entry"]["id"] for i in range(6)]
    ids += [world.fronted(friend="rahul", amount=f"{7 + i}.00", title=f"F{i}")["entry"]["id"] for i in range(5)]
    p, r = settle_together(world, [{"billId": i} for i in ids])
    assert r.status_code == 201, r.text
    assert p["amountPoints"] == (sum(range(10, 16)) - sum(range(7, 12))) * 100
    assert world.bills() == [] and world.friend_balance("rahul") == 0


def test_a_settled_bill_cannot_be_chosen_again(both):
    world, dinner, movie, taxi = both
    settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)])
    assert plan(world, [{"billId": dinner}]).status_code == 422                  # nothing left on it


def test_together_settlement_works_in_strict_mode_too(both):
    world, dinner, movie, taxi = both
    world.set_mode("STRICT")
    _, r = settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)])
    assert r.status_code == 201, r.text
    assert world.bills() == []


def test_the_note_can_change_but_a_payments_amount_cannot(both):
    world, dinner, movie, taxi = both
    _, r = settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)], note="UPI 1")
    pay = r.json()["transactions"][0]
    assert world.api.patch(f"/settlements/{pay['id']}", json={"note": "UPI 2"}).status_code == 200
    assert world.api.get(f"/transactions/{pay['id']}").json()["memo"] == "UPI 2"
    assert world.api.get(f"/transactions/{pay['id']}").json()["amount"]["points"] == pay["amount"]["points"]


def test_deleting_a_bill_that_is_paired_needs_the_override_once_a_payment_rests_on_it(both):
    world, dinner, movie, taxi = both
    settle_together(world, [{"billId": b} for b in (dinner, movie, taxi)])
    blocked = world.api.delete(f"/transactions/{dinner}")
    assert blocked.status_code == 409 and blocked.json()["error_type"] == "BillDependencyError"
    assert world.api.delete(f"/transactions/{dinner}", params={"removeLinked": True}).status_code == 200
    assert bill(world, taxi)["matched"]["points"] == 0            # the pair went with the bill
