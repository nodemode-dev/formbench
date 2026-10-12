from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.engine import activity, targets
from app.engine.commands import CommandError, Ctx
from app.models.report import Comment, Report
from app.models.social import Notification, ReputationEvent, Vote
from app.social.refs import canon, split

KINDS = {"up": ("report", "comment", "poll"), "stance": ("row",), "matters": ("row",), "rating": ("product",)}
MINE = {"report": ("up",), "comment": ("up",), "poll": ("up",), "row": ("stance", "grade", "matters"), "product": ("rating",)}


def blank(ref: str) -> dict[str, Any]:
    return {"target": ref, "up": 0, "agree": 0, "disagree": 0, "matters": 0, "rating_avg": None, "rating_count": 0}


def tallies(db: Session, refs: list[str], account_id: int | None) -> dict[str, dict[str, Any]]:
    out = {ref: blank(ref) for ref in refs}
    if refs:
        sums: dict[str, int] = {}
        grouped = db.execute(
            select(Vote.target, Vote.dimension, Vote.stance, func.count(Vote.id), func.coalesce(func.sum(Vote.value), 0))
            .where(Vote.target.in_(refs))
            .group_by(Vote.target, Vote.dimension, Vote.stance)
        ).all()
        for ref, dimension, stance, count, total in grouped:
            item = out.get(ref)
            if item is None:
                continue
            if dimension in ("up", "matters"):
                item[dimension] += count
            elif dimension == "stance" and stance in ("agree", "disagree"):
                item[stance] += count
            elif dimension == "rating":
                item["rating_count"] += count
                sums[ref] = sums.get(ref, 0) + int(total)
        for ref, total in sums.items():
            n = out[ref]["rating_count"]
            out[ref]["rating_avg"] = round(total / n, 2) if n else None
    if account_id is None:
        for item in out.values():
            item["mine"] = None
        return out
    for ref, item in out.items():
        item["mine"] = {key: (False if key in ("up", "matters") else None) for key in MINE.get(split(ref)[0], ())}
    if refs:
        for vote in db.scalars(select(Vote).where(Vote.account_id == account_id, Vote.target.in_(refs))):
            mine = out[vote.target]["mine"]
            if vote.dimension in ("up", "matters"):
                mine[vote.dimension] = vote.value > 0
            elif vote.dimension == "stance":
                mine["stance"] = vote.stance
                mine["grade"] = vote.grade
            elif vote.dimension == "rating":
                mine["rating"] = vote.value
    return out


def _wanted(dimension: str, value: int | None, stance: str | None, grade: str | None) -> dict[str, Any] | None:
    if dimension != "stance" and (stance is not None or grade is not None):
        raise CommandError(f"{dimension} votes take only a value; stance and grade belong to stance votes on rows", 422)
    if dimension in ("up", "matters"):
        chosen = 1 if value is None else value
        if chosen not in (0, 1):
            raise CommandError(f"{dimension} votes take value 1 to vote or 0 to clear", 422)
        return None if chosen == 0 else {"value": 1, "stance": None, "grade": None}
    if dimension == "rating":
        if value is None or not 0 <= value <= 5:
            raise CommandError("rating votes take value 1 to 5, or 0 to clear", 422)
        return None if value == 0 else {"value": value, "stance": None, "grade": None}
    if value not in (None, 0, 1):
        raise CommandError("stance votes take stance agree or disagree, or value 0 to clear", 422)
    if stance is None or value == 0:
        return None
    if grade is not None and stance != "disagree":
        raise CommandError("a grade goes only with a disagree stance", 422)
    return {"value": 1, "stance": stance, "grade": grade}


def _sync_count(ctx: Ctx, kind: str, ref: str, count: int) -> None:
    key = int(split(ref)[1])
    if kind == "report":
        ctx.db.execute(update(Report).where(Report.id == key).values(up_count=count, updated_at=Report.updated_at)
                       .execution_options(synchronize_session=False))
    elif kind == "comment":
        ctx.db.execute(update(Comment).where(Comment.id == key).values(up_count=count).execution_options(synchronize_session=False))


def _credit(ctx: Ctx, kind: str, ref: str, owner: int | None, voter: int) -> None:
    if owner is None:
        return
    if kind == "comment":
        note = f"voter:{voter}"
        seen = ctx.db.scalar(select(ReputationEvent.id).where(ReputationEvent.account_id == owner, ReputationEvent.reason == "comment_upvoted",
                                                              ReputationEvent.target == ref, ReputationEvent.note == note).limit(1))
        if seen is not None:
            return
        activity.award(ctx, owner, "comment_upvoted", target=ref, note=note)
    else:
        seen = ctx.db.scalar(select(Notification.id).where(Notification.account_id == owner, Notification.kind == "report.upvoted",
                                                           Notification.target == ref, Notification.actor_id == voter).limit(1))
        if seen is not None:
            return
    activity.notify(ctx, owner, f"{kind}.upvoted", target=ref)


def cast(ctx: Ctx, target: str, dimension: str, value: int | None, stance: str | None, grade: str | None) -> dict[str, Any]:
    account = ctx.require("tester")
    ref = canon(target)
    kind = split(ref)[0]
    if kind not in KINDS[dimension]:
        raise CommandError(f"{dimension} votes go on {' or '.join(KINDS[dimension])} targets, not {kind}", 422)
    found = targets.require(ctx.db, ref)
    if found.get("hidden"):
        raise CommandError("This was hidden by a moderator and no longer takes votes", 409)
    if kind in ("report", "comment") and found.get("owner") == account.id:
        raise CommandError(f"You cannot vote on your own {kind}", 409)
    wanted = _wanted(dimension, value, stance, grade)
    vote = ctx.db.scalars(select(Vote).where(Vote.target == ref, Vote.account_id == account.id, Vote.dimension == dimension)).one_or_none()
    was_on = vote is not None
    if wanted is None:
        if vote is not None:
            ctx.db.delete(vote)
    else:
        if vote is None:
            vote = Vote(target=ref, account_id=account.id, dimension=dimension)
            ctx.db.add(vote)
        vote.value = wanted["value"]
        vote.stance = wanted["stance"]
        vote.grade = wanted["grade"]
    ctx.db.flush()
    tally = tallies(ctx.db, [ref], account.id)[ref]
    if dimension == "up":
        _sync_count(ctx, kind, ref, tally["up"])
        if wanted is not None and not was_on and kind in ("report", "comment"):
            _credit(ctx, kind, ref, found.get("owner"), account.id)
    ctx.emit("vote", target=ref, tally={k: v for k, v in tally.items() if k != "mine"})
    return tally
