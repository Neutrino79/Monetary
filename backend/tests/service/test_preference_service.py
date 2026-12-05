"""UI preferences: the server guards the store (key, size, count) and never reads inside a value."""
import pytest

from monetary.application import preference_service as svc
from monetary.domain.exceptions import ValidationError


def test_save_replaces_and_lists_in_key_order(conn):
    svc.save(conn, "view.transactions", {"v": 1, "data": {"sort": "date"}})
    svc.save(conn, "ui.theme", {"v": 1, "data": {"theme": "dark"}})
    again = svc.save(conn, "view.transactions", {"v": 1, "data": {"sort": "amount"}})
    listed = svc.list_preferences(conn)
    assert [p["key"] for p in listed] == ["ui.theme", "view.transactions"]
    assert listed[1]["value"]["data"]["sort"] == "amount" and listed[1]["updated_at"] == again["updated_at"]


@pytest.mark.parametrize("key", ["", "Theme", "ui..theme", "ui.", "1ui", "ui theme", "a.b.c.d.e", "x" * 33,
                                 "ui.theme; DROP TABLE account"])
def test_bad_keys_are_rejected(conn, key):
    with pytest.raises(ValidationError):
        svc.save(conn, key, {"v": 1})
    with pytest.raises(ValidationError):
        svc.reset(conn, key)


def test_a_value_must_be_an_object_and_small(conn):
    with pytest.raises(ValidationError):
        svc.save(conn, "ui.theme", ["dark"])  # type: ignore[arg-type]
    with pytest.raises(ValidationError, match="16 KB"):
        svc.save(conn, "ui.theme", {"v": 1, "data": {"blob": "x" * svc.MAX_VALUE_BYTES}})
    assert svc.list_preferences(conn) == []


def test_the_number_of_keys_is_capped_but_existing_keys_can_still_change(conn):
    for i in range(svc.MAX_KEYS):
        svc.save(conn, f"view.s{i}", {"v": 1})
    with pytest.raises(ValidationError, match="At most"):
        svc.save(conn, "view.extra", {"v": 1})
    svc.save(conn, "view.s0", {"v": 2})  # an update is not a new key
    svc.reset(conn, "view.s1")
    svc.save(conn, "view.extra", {"v": 1})


def test_reset_one_and_reset_all(conn):
    svc.save(conn, "ui.theme", {"v": 1})
    svc.save(conn, "view.transactions", {"v": 1})
    svc.reset(conn, "view.transactions")
    svc.reset(conn, "view.transactions")  # never saved: still fine
    assert [p["key"] for p in svc.list_preferences(conn)] == ["ui.theme"]
    assert svc.reset_all(conn) == 1 and svc.list_preferences(conn) == []
