"""All SQL for UI preferences: one JSON text value per key (the web app owns what is inside)."""

from __future__ import annotations


def list_all(conn) -> list[dict]:
    rows = conn.execute("SELECT key, value, updated_at FROM ui_preference ORDER BY key").fetchall()
    return [dict(r) for r in rows]


def get(conn, key: str) -> dict | None:
    row = conn.execute("SELECT key, value, updated_at FROM ui_preference WHERE key = ?", (key,)).fetchone()
    return dict(row) if row else None


def count(conn) -> int:
    return conn.execute("SELECT COUNT(*) FROM ui_preference").fetchone()[0]


def upsert(conn, key: str, value: str, now: str) -> None:
    conn.execute(
        "INSERT INTO ui_preference (key, value, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        (key, value, now))


def delete(conn, key: str) -> bool:
    return conn.execute("DELETE FROM ui_preference WHERE key = ?", (key,)).rowcount > 0


def delete_all(conn) -> int:
    return conn.execute("DELETE FROM ui_preference").rowcount
