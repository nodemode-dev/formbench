from typing import Any

from sqlalchemy import Select, and_, func, select
from sqlalchemy.orm import Session

from app.core import config
from app.core.db import iso
from app.engine.dto import account_ref
from app.models.account import Account, ApiToken, Passkey
from app.models.report import Comment, Report
from app.models.social import Notification
from app.models.testing import Result, RowVerification, TestSession

EARLY_TESTERS = 100
BUG_HUNTER = 5


def _count(db: Session, stmt: Select) -> int:
    return int(db.scalar(stmt) or 0)


def me(db: Session, account: Account) -> dict[str, Any]:
    unread = _count(db, select(func.count(Notification.id)).where(Notification.account_id == account.id, Notification.read_at.is_(None)))
    has_passkey = db.scalar(select(Passkey.id).where(Passkey.account_id == account.id).limit(1)) is not None
    return {**(account_ref(account) or {}), "email": account.email, "github_login": account.github_login,
            "created_at": iso(account.created_at), "has_passkey": has_passkey, "unread": unread,
            "owner": config.LOCAL and account.handle == config.OWNER_HANDLE}


def links(value: Any) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for item in value if isinstance(value, list) else []:
        if isinstance(item, dict) and isinstance(item.get("url"), str):
            out.append({"label": str(item.get("label") or item["url"]), "url": item["url"]})
    return out


def stats(db: Session, account_id: int) -> dict[str, int]:
    reports = select(func.count(Report.id)).where(Report.author_id == account_id, Report.hidden.is_(False))
    agreed = and_(RowVerification.row_id == Result.row_id, RowVerification.release == Result.release, RowVerification.observed == Result.observed,
                  RowVerification.via == "review")
    return {
        "reports": _count(db, reports),
        "verified_reports": _count(db, reports.where(Report.verified_at.is_not(None))),
        "results": _count(db, select(func.count(Result.id)).where(Result.account_id == account_id)),
        "verified_results": _count(db, select(func.count(Result.id)).join(RowVerification, agreed).where(Result.account_id == account_id)),
        "sessions": _count(db, select(func.count(TestSession.id)).where(TestSession.account_id == account_id, TestSession.status != "abandoned")),
        "comments": _count(db, select(func.count(Comment.id)).where(Comment.account_id == account_id, Comment.hidden.is_(False))),
    }


def badges(db: Session, account: Account, counts: dict[str, int]) -> list[str]:
    if account.role == "banned":
        return []
    out: list[str] = []
    if account.role == "admin":
        out.append("Admin")
    elif account.role == "maintainer":
        out.append("Maintainer")
    elif account.role == "verified":
        out.append("Verified tester")
    if _count(db, select(func.count(Account.id)).where(Account.id < account.id)) < EARLY_TESTERS:
        out.append("Early tester")
    if counts["verified_reports"] >= BUG_HUNTER:
        out.append("Bug hunter")
    return out


def profile(db: Session, account: Account) -> dict[str, Any]:
    counts = stats(db, account.id)
    return {**(account_ref(account) or {}), "bio": account.bio or "", "links": links(account.links), "github_login": account.github_login,
            "created_at": iso(account.created_at), "stats": counts, "badges": badges(db, account, counts)}


def token(item: ApiToken) -> dict[str, Any]:
    return {"id": item.id, "name": item.name, "prefix": item.prefix, "scopes": list(item.scopes or []), "created_at": iso(item.created_at),
            "last_used_at": iso(item.last_used_at), "expires_at": iso(item.expires_at)}


def passkey(item: Passkey) -> dict[str, Any]:
    return {"id": item.id, "name": item.name, "created_at": iso(item.created_at), "last_used_at": iso(item.last_used_at)}
