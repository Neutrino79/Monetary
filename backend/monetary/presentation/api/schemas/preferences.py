from __future__ import annotations

from typing import Any

from pydantic import Field

from monetary.presentation.api.schemas.common import ApiModel


class PreferenceOut(ApiModel):
    key: str
    value: dict[str, Any] = Field(description="Opaque JSON object owned by the web app, e.g. {\"v\": 1, \"data\": {...}}")
    updated_at: str


class PreferenceIn(ApiModel):
    value: dict[str, Any] = Field(description="A JSON object, at most 16 KB when serialised")


class PreferencesOut(ApiModel):
    items: list[PreferenceOut]
