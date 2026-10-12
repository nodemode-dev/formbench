from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.engine import targets
from app.engine.commands import CommandError, Ctx
from app.models.social import Follow
from app.social.refs import canon, split


def ensure(db: Session, account_id: int, ref: str) -> None:
    if db.get(Follow, (account_id, ref)) is None:
        db.add(Follow(account_id=account_id, target=ref))
        db.flush()


def followers(db: Session, refs: list[str]) -> dict[str, int]:
    if not refs:
        return {}
    counted = db.execute(select(Follow.target, func.count()).where(Follow.target.in_(refs)).group_by(Follow.target)).all()
    return {ref: int(n) for ref, n in counted}


def set_follow(ctx: Ctx, target: str, on: bool) -> dict[str, Any]:
    account = ctx.require("tester")
    ref = canon(target)
    found = targets.require(ctx.db, ref)
    if found.get("hidden") and not ctx.at_least("maintainer"):
        raise CommandError(f"{ref} was not found", 404)
    if split(ref)[0] == "account" and found.get("owner") == account.id:
        raise CommandError("You cannot follow yourself", 422)
    current = ctx.db.get(Follow, (account.id, ref))
    if on and current is None:
        ctx.db.add(Follow(account_id=account.id, target=ref))
    elif not on and current is not None:
        ctx.db.delete(current)
    ctx.db.flush()
    return {"target": ref, "on": on, "followers": followers(ctx.db, [ref]).get(ref, 0)}


def state(ctx: Ctx, refs: list[str]) -> dict[str, dict[str, Any]]:
    counts = followers(ctx.db, refs)
    mine: set[str] = set()
    if ctx.account is not None and refs:
        mine = set(ctx.db.scalars(select(Follow.target).where(Follow.account_id == ctx.account.id, Follow.target.in_(refs))))
    return {ref: {"on": ref in mine, "followers": counts.get(ref, 0)} for ref in refs}


def listing(ctx: Ctx) -> list[dict[str, Any]]:
    account = ctx.require("tester")
    rows = ctx.db.scalars(select(Follow).where(Follow.account_id == account.id).order_by(Follow.created_at.desc())).all()
    out: list[dict[str, Any]] = []
    for row in rows:
        try:
            found = targets.resolve(ctx.db, row.target)
        except CommandError:
            found = None
        if found is None or (found.get("hidden") and not ctx.at_least("maintainer")):
            continue
        out.append({"target": row.target, "title": found.get("title") or row.target, "url": found.get("url") or "/", "kind": split(row.target)[0]})
    return out
