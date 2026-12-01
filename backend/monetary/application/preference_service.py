"""UI preferences: opaque JSON the web app keeps per ledger (theme, landing page, saved filters and sorting).

The server only guards the store (key shape, value size, number of keys); what a value means, its version
and how an old one is upgraded belong to the web app, so a screen can change its settings without a
backend release."""

from __future__ import annotations

import json
import re
from typing import Any

from monetary.domain.exceptions import ValidationError
from monetary.infrastructure import preference_repository as repo
from monetary.domain.time_utils import utc_now_iso

__all__ = ["MAX_KEYS", "MAX_VALUE_BYTES", "list_preferences", "save", "reset", "reset_all"]

MAX_KEYS = 64
MAX_VALUE_BYTES = 16 * 1024
_KEY = re.compile(r"^[a-z][A-Za-z0-9]{0,31}(\.[A-Za-z][A-Za-z0-9]{0,31}){0,3}$")


def _check_key(key: str) -> str:
    if not _KEY.match(key):
        raise ValidationError("A preference key is dotted words such as 'view.transactions' "
                              "(letters and digits, up to four parts).")
    return key


def list_preferences(conn) -> list[dict]:
    out = []
    for row in repo.list_all(conn):
        out.append({"key": row["key"], "value": json.loads(row["value"]), "updated_at": row["updated_at"]})
    return out


def save(conn, key: str, value: dict[str, Any]) -> dict:
    """Create or replace one preference; returns it as stored."""
    _check_key(key)
    if not isinstance(value, dict):
        raise ValidationError("A preference value must be a JSON object.")
    text = json.dumps(value, separators=(",", ":"), ensure_ascii=False)
    if len(text.encode("utf-8")) > MAX_VALUE_BYTES:
        raise ValidationError(f"A preference value can be at most {MAX_VALUE_BYTES // 1024} KB.")
    if repo.get(conn, key) is None and repo.count(conn) >= MAX_KEYS:
        raise ValidationError(f"At most {MAX_KEYS} preferences can be stored; reset some first.")
    now = utc_now_iso()
    repo.upsert(conn, key, text, now)
    return {"key": key, "value": value, "updated_at": now}


def reset(conn, key: str) -> None:
    """Forget one preference. Resetting one that was never saved is fine (the goal state is the same)."""
    repo.delete(conn, _check_key(key))


def reset_all(conn) -> int:
    return repo.delete_all(conn)
