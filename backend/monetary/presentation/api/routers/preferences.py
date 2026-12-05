from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends

from monetary.application import preference_service
from monetary.config import API_PREFIX
from monetary.presentation.api.deps import get_current_owner, DB
from monetary.presentation.api.schemas.common import MessageOut
from monetary.presentation.api.schemas.preferences import PreferenceIn, PreferenceOut, PreferencesOut

router = APIRouter(prefix=f"{API_PREFIX}/preferences", tags=["preferences"])


@router.get("", response_model=PreferencesOut)
def list_preferences(conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    """Every saved preference of this ledger in one call (the web app loads them all after sign-in)."""
    return PreferencesOut(items=[PreferenceOut(**p) for p in preference_service.list_preferences(conn)])


@router.put("/{key}", response_model=PreferenceOut)
def save_preference(key: str, payload: PreferenceIn, conn: sqlite3.Connection = DB,
                    owner: dict = Depends(get_current_owner)):
    """Create or replace one preference. The value is an opaque JSON object; the server checks the key
    (dotted words), the size (16 KB) and the number of keys (64) and never reads inside the value."""
    return PreferenceOut(**preference_service.save(conn, key, payload.value))


@router.delete("/{key}", response_model=MessageOut)
def reset_preference(key: str, conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    """Forget one preference so the screen goes back to its defaults (also fine if it was never saved)."""
    preference_service.reset(conn, key)
    return MessageOut(detail=f"Preference {key} reset.")


@router.delete("", response_model=MessageOut)
def reset_all_preferences(conn: sqlite3.Connection = DB, owner: dict = Depends(get_current_owner)):
    """Forget every saved preference of this ledger."""
    count = preference_service.reset_all(conn)
    return MessageOut(detail=f"{count} preference(s) reset.")
