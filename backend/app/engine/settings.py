from typing import Any

from sqlalchemy.orm import Session

from app.models.core import Setting

DEFAULTS: dict[str, Any] = {
    "verify.min_independent": 2,
    "verify.agent_counts": True,
    "roles.verified_threshold": 50,
    "tickets.auto_open": False,
    "tickets.labels": ["formbench"],
    "polls.min_role": "verified",
    "reports.edit_window_minutes": 60,
    "site.announcement": "",
    "parity_checkout": "",
    "review_key": "",
    "review_login": "",
}

KEPT: dict[str, Any] = {"review_proof": "", "github_proof": ""}

PUBLIC = ("verify.min_independent", "verify.agent_counts", "roles.verified_threshold", "polls.min_role", "site.announcement")


def get(db: Session, key: str) -> Any:
    row = db.get(Setting, key)
    if row is not None:
        return row.value
    if key in KEPT:
        return KEPT[key]
    if key not in DEFAULTS:
        raise KeyError(key)
    return DEFAULTS[key]


def put(db: Session, key: str, value: Any, account_id: int | None) -> Any:
    if key not in DEFAULTS and key not in KEPT:
        raise KeyError(key)
    row = db.get(Setting, key)
    if row is None:
        db.add(Setting(key=key, value=value, updated_by=account_id))
    else:
        row.value = value
        row.updated_by = account_id
    return value


def snapshot(db: Session, public_only: bool) -> dict[str, Any]:
    keys = PUBLIC if public_only else tuple(DEFAULTS)
    return {key: get(db, key) for key in keys}
