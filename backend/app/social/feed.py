from typing import Any

from sqlalchemy import func, or_, select, update

from app.core.db import iso, now
from app.engine import targets
from app.engine.commands import CommandError, Ctx
from app.engine.dto import accounts_by_ids, clamp
from app.models.account import Account
from app.models.social import Activity, Follow, Notification
from app.social import polls
from app.social.phrases import Phrases
from app.social.refs import split


def _resolve(ctx: Ctx, cache: dict[str, dict | None], ref: str | None) -> dict | None:
    if not ref:
        return None
    if ref not in cache:
        try:
            cache[ref] = targets.resolve(ctx.db, ref)
        except CommandError:
            cache[ref] = None
    return cache[ref]


def _page(rows: list, size: int) -> tuple[list, int | None]:
    more = len(rows) > size
    rows = rows[:size]
    return rows, (rows[-1].id if more and rows else None)


def listing(ctx: Ctx, scope: str | None, product: str | None, kinds: list | None, actor: str | None, cursor: int | None,
            limit: int | None) -> dict[str, Any]:
    polls.sweep(ctx)
    size = clamp(limit, 1, 50, 20)
    chosen = scope or "all"
    query = select(Activity).where(Activity.public.is_(True))
    if chosen == "product" and not product:
        raise CommandError("scope product needs a product", 422)
    if product:
        query = query.where(Activity.product_id == product)
    if chosen == "following":
        if ctx.account is None:
            raise CommandError("sign in to see activity from what you follow", 401)
        refs = list(ctx.db.scalars(select(Follow.target).where(Follow.account_id == ctx.account.id)))
        products = [split(ref)[1] for ref in refs if split(ref)[0] == "product"]
        handles = [split(ref)[1] for ref in refs if split(ref)[0] == "account"]
        people = list(ctx.db.scalars(select(Account.id).where(Account.handle.in_(handles)))) if handles else []
        conditions = []
        if refs:
            conditions.append(Activity.target.in_(refs))
        if products:
            conditions.append(Activity.product_id.in_(products))
        if people:
            conditions.append(Activity.actor_id.in_(people))
        if not conditions:
            return {"items": [], "next": None}
        query = query.where(or_(*conditions))
    if kinds:
        if any(not isinstance(k, str) or not k for k in kinds):
            raise CommandError("kinds are activity kinds such as report.created, or a family such as report", 422)
        exact = [k for k in kinds if "." in k]
        families = [k for k in kinds if "." not in k]
        matches = ([Activity.kind.in_(exact)] if exact else []) + [Activity.kind.like(f"{family}.%") for family in families]
        query = query.where(or_(*matches))
    if actor:
        found = ctx.db.scalars(select(Account).where(Account.handle == actor)).first()
        if found is None:
            raise CommandError(f"There is no account called {actor}", 404)
        query = query.where(Activity.actor_id == found.id)
    if cursor:
        query = query.where(Activity.id < cursor)
    rows, after = _page(list(ctx.db.scalars(query.order_by(Activity.id.desc()).limit(size + 1))), size)
    people_by = accounts_by_ids(ctx.db, {r.actor_id for r in rows if r.actor_id is not None})
    phrases = Phrases(ctx.db)
    cache: dict[str, dict | None] = {}
    moderator = ctx.at_least("maintainer")
    items: list[dict[str, Any]] = []
    for row in rows:
        found = _resolve(ctx, cache, row.target)
        if found is not None and found.get("hidden") and not moderator:
            continue
        who = people_by.get(row.actor_id) if row.actor_id is not None else None
        items.append({
            "id": row.id, "kind": row.kind, "actor": who, "product": row.product_id, "target": row.target,
            "target_title": found.get("title") if found else None, "target_url": found.get("url") if found else None,
            "data": row.data or {}, "created_at": iso(row.created_at), "text": phrases.activity(row, who["display_name"] if who else None),
        })
    return {"items": items, "next": after}


def _unread(ctx: Ctx, account_id: int) -> int:
    return int(ctx.db.scalar(select(func.count(Notification.id)).where(Notification.account_id == account_id, Notification.read_at.is_(None))) or 0)


def notifications(ctx: Ctx, unread_only: bool | None, cursor: int | None, limit: int | None) -> dict[str, Any]:
    account = ctx.require("tester")
    polls.sweep(ctx)
    ctx.db.flush()
    size = clamp(limit, 1, 50, 20)
    query = select(Notification).where(Notification.account_id == account.id)
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    if cursor:
        query = query.where(Notification.id < cursor)
    rows, after = _page(list(ctx.db.scalars(query.order_by(Notification.id.desc()).limit(size + 1))), size)
    people_by = accounts_by_ids(ctx.db, {r.actor_id for r in rows if r.actor_id is not None})
    phrases = Phrases(ctx.db)
    cache: dict[str, dict | None] = {}
    items: list[dict[str, Any]] = []
    for row in rows:
        found = _resolve(ctx, cache, row.target)
        who = people_by.get(row.actor_id) if row.actor_id is not None else None
        items.append({
            "id": row.id, "kind": row.kind, "target": row.target, "target_title": found.get("title") if found else None,
            "target_url": found.get("url") if found else None, "actor": who, "data": row.data or {}, "created_at": iso(row.created_at),
            "read": row.read_at is not None, "text": phrases.notice(row, who["display_name"] if who else None),
        })
    return {"items": items, "next": after, "unread": _unread(ctx, account.id)}


def mark_read(ctx: Ctx, ids: list | None, all_: bool | None) -> dict[str, int]:
    account = ctx.require("tester")
    query = update(Notification).where(Notification.account_id == account.id, Notification.read_at.is_(None))
    if all_:
        ctx.db.execute(query.values(read_at=now()).execution_options(synchronize_session=False))
    elif ids:
        if any(not isinstance(i, int) or isinstance(i, bool) for i in ids):
            raise CommandError("ids are notification ids", 422)
        ctx.db.execute(query.where(Notification.id.in_(ids)).values(read_at=now()).execution_options(synchronize_session=False))
    else:
        raise CommandError("pass ids to mark some notifications read, or all true to mark every one", 422)
    return {"unread": _unread(ctx, account.id)}
