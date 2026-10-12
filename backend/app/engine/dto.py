from typing import Any

from sqlalchemy.orm import Session

from app.core.db import iso
from app.models.account import Account
from app.models.core import Attachment


def account_ref(account: Account | None) -> dict[str, Any] | None:
    if account is None:
        return None
    return {"id": account.id, "handle": account.handle, "display_name": account.display_name or account.handle,
            "avatar_url": account.avatar_url, "role": account.role, "reputation": account.reputation}


def account_by_id(db: Session, account_id: int | None) -> dict[str, Any] | None:
    return account_ref(db.get(Account, account_id)) if account_id is not None else None


def accounts_by_ids(db: Session, ids: set[int]) -> dict[int, dict[str, Any]]:
    if not ids:
        return {}
    found = db.query(Account).filter(Account.id.in_(ids)).all()
    return {a.id: account_ref(a) for a in found}


def attachment(item: Attachment) -> dict[str, Any]:
    return {"id": item.id, "name": item.name, "mime": item.mime, "size": item.size, "width": item.width, "height": item.height,
            "url": f"/api/attachments/{item.id}/{item.name}", "created_at": iso(item.created_at)}


def clamp(value: int | None, low: int, high: int, default: int) -> int:
    if value is None:
        return default
    return max(low, min(high, int(value)))
