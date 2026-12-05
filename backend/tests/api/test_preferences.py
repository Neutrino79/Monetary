"""UI preferences over HTTP: one opaque JSON object per key, private to the signed-in user's own ledger."""
from __future__ import annotations

from tests.api.test_multi_tenant import NEWCOMER, _approve, _bearer, _login
from tests.support.sample_data import API, OWNER


def test_save_list_replace_and_reset(api):
    assert api.get("/preferences").json() == {"items": []}
    body = {"value": {"v": 1, "data": {"sort": {"by": "date", "dir": "desc"}}}}
    saved = api.put("/preferences/view.transactions", json=body)
    assert saved.status_code == 200 and saved.json()["key"] == "view.transactions"
    assert saved.json()["value"] == body["value"] and saved.json()["updatedAt"]

    api.put("/preferences/ui.theme", json={"value": {"v": 1, "data": {"theme": "light"}}})
    api.put("/preferences/ui.theme", json={"value": {"v": 1, "data": {"theme": "dark"}}})
    items = api.get("/preferences").json()["items"]
    assert [i["key"] for i in items] == ["ui.theme", "view.transactions"]
    assert items[0]["value"]["data"]["theme"] == "dark"

    assert api.delete("/preferences/ui.theme").status_code == 200
    assert api.delete("/preferences/ui.theme").status_code == 200   # idempotent
    assert [i["key"] for i in api.get("/preferences").json()["items"]] == ["view.transactions"]
    assert "1 preference(s)" in api.delete("/preferences").json()["detail"]
    assert api.get("/preferences").json() == {"items": []}


def test_bad_input_is_a_422_and_stores_nothing(api):
    assert api.put("/preferences/Not-A-Key", json={"value": {"v": 1}}).status_code == 422
    assert api.put("/preferences/ui.theme", json={"value": ["dark"]}).status_code == 422
    assert api.put("/preferences/ui.theme", json={"value": {"blob": "x" * 20000}}).status_code == 422
    assert api.put("/preferences/ui.theme", json={}).status_code == 422
    assert api.get("/preferences").json() == {"items": []}


def test_it_needs_a_signed_in_user(anon):
    assert anon.get("/preferences").status_code == 401
    assert anon.put("/preferences/ui.theme", json={"value": {}}).status_code == 401
    assert anon.delete("/preferences").status_code == 401


def test_each_user_has_their_own_preferences(client, api_data_dir):
    owner = {"Authorization": f"Bearer {client.post(f'{API}/setup/init', json=OWNER).json()['accessToken']}"}
    client.post(f"{API}/auth/register", json=NEWCOMER)
    _approve(api_data_dir, NEWCOMER["email"])
    ravi = _bearer(_login(client, NEWCOMER["email"], NEWCOMER["password"]))

    client.put(f"{API}/preferences/ui.theme", headers=owner, json={"value": {"v": 1, "data": {"theme": "light"}}})
    assert client.get(f"{API}/preferences", headers=ravi).json() == {"items": []}
    client.put(f"{API}/preferences/ui.theme", headers=ravi, json={"value": {"v": 1, "data": {"theme": "dark"}}})
    client.delete(f"{API}/preferences", headers=ravi)
    mine = client.get(f"{API}/preferences", headers=owner).json()["items"]
    assert [i["value"]["data"]["theme"] for i in mine] == ["light"]  # Ravi's reset did not touch the owner's
