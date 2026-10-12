from typing import Any

from sqlalchemy import select

from app.core.db import iso
from app.engine import settings
from app.engine.commands import Ctx
from app.models.account import RANK, Account
from app.models.social import Activity, Follow, Notification, ReputationEvent

POINTS = {
    "report_verified": 10,
    "reproduction_counted": 3,
    "result_verified": 2,
    "proposal_accepted": 8,
    "feature_accepted": 5,
    "comment_upvoted": 1,
    "content_removed": -10,
}


def record(ctx: Ctx, kind: str, *, target: str | None = None, product: str | None = None, data: dict[str, Any] | None = None,
           public: bool = True, actor_id: int | None = None) -> Activity:
    item = Activity(kind=kind, actor_id=actor_id if actor_id is not None else ctx.account_id, product_id=product, target=target,
                    data=data or {}, public=public)
    ctx.db.add(item)
    ctx.db.flush()
    if public:
        ctx.emit("activity", id=item.id, kind=kind, product=product, target=target, at=iso(item.created_at))
    return item


def notify(ctx: Ctx, account_id: int | None, kind: str, *, target: str | None = None, data: dict[str, Any] | None = None) -> None:
    if account_id is None or account_id == ctx.account_id:
        return
    item = Notification(account_id=account_id, kind=kind, target=target, actor_id=ctx.account_id, data=data or {})
    ctx.db.add(item)
    ctx.db.flush()
    ctx.emit("notification", audience=account_id, id=item.id, kind=kind, target=target)


def notify_followers(ctx: Ctx, target: str, kind: str, *, data: dict[str, Any] | None = None, skip: set[int] | None = None) -> int:
    ids = ctx.db.scalars(select(Follow.account_id).where(Follow.target == target)).all()
    sent = 0
    for account_id in ids:
        if skip and account_id in skip:
            continue
        notify(ctx, account_id, kind, target=target, data=data)
        sent += 1
    return sent


def award(ctx: Ctx, account_id: int | None, reason: str, *, target: str | None = None, points: int | None = None, note: str = "") -> int:
    if account_id is None:
        return 0
    value = POINTS.get(reason, 0) if points is None else points
    if value == 0:
        return 0
    account = ctx.db.get(Account, account_id)
    if account is None:
        return 0
    ctx.db.add(ReputationEvent(account_id=account_id, points=value, reason=reason, target=target, note=note))
    account.reputation = (account.reputation or 0) + value
    threshold = int(settings.get(ctx.db, "roles.verified_threshold"))
    if account.role == "tester" and account.reputation >= threshold:
        account.role = "verified"
        notify(ctx, account.id, "role.promoted", data={"role": "verified"})
    ctx.emit("reputation", audience=account.id, reputation=account.reputation, role=account.role)
    return value


def is_at_least(account: Account | None, role: str) -> bool:
    return account is not None and RANK.get(account.role, -1) >= RANK[role]
