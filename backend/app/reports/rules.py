from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.db import now
from app.engine import activity, hooks, settings
from app.engine.commands import Ctx
from app.models.account import Account
from app.models.parity import Product
from app.models.report import Comment, Flag, Report, Reproduction, StatusChange
from app.models.social import Follow, Poll, ReputationEvent
from app.models.testing import TestSession
from app.reports.text import jaccard, release_key, tokens, words

OPEN = ("open", "triaged", "verified", "in_progress")
ACTIVE = OPEN + ("fixed",)
VERIFIABLE = ("open", "triaged")
SETTLED = ("closed", "duplicate")
KEEPS_FIX = ("fixed", "verified_fixed", "closed")
ACCEPTED = ("roadmap", "in_progress", "fixed")
KIND_GROUPS = {"bug": ("bug",), "feature": ("feature", "idea"), "idea": ("feature", "idea"), "feedback": ("feedback",)}
SIMILAR_THRESHOLD = 0.25
AGENT_VIAS = ("agent", "mcp")


def ref(report: Report) -> str:
    return f"report:{report.id}"


def emit(ctx: Ctx, report: Report, action: str) -> None:
    ctx.emit("report", id=report.id, action=action, product=report.product_id, status=report.status, kind=report.kind,
             reproductions=report.reproductions_count or 0, comments=report.comments_count or 0)


def award_once(ctx: Ctx, account_id: int | None, reason: str, target: str) -> int:
    if account_id is None:
        return 0
    seen = ctx.db.scalar(select(ReputationEvent.id).where(ReputationEvent.account_id == account_id, ReputationEvent.reason == reason,
                                                          ReputationEvent.target == target).limit(1))
    if seen is not None:
        return 0
    return activity.award(ctx, account_id, reason, target=target)


def follow(db: Session, account_id: int, target: str) -> None:
    if db.get(Follow, (account_id, target)) is None:
        db.add(Follow(account_id=account_id, target=target))


def session_mode(db: Session, session_id: int | None) -> str | None:
    if session_id is None:
        return None
    found = db.get(TestSession, session_id)
    return found.mode if found is not None else None


def consensus(db: Session, report: Report) -> tuple[str, dict[int, bool]] | None:
    needed = max(1, int(settings.get(db, "verify.min_independent")))
    agents_count = bool(settings.get(db, "verify.agent_counts"))
    reps = list(db.scalars(select(Reproduction).where(Reproduction.report_id == report.id)))
    ids = {report.author_id} | {r.account_id for r in reps}
    people = {a.id: a for a in db.scalars(select(Account).where(Account.id.in_(ids)))}

    def counts(account_id: int, agent: bool) -> bool:
        who = people.get(account_id)
        if who is None or who.role == "banned":
            return False
        return not agent or (agents_count and activity.is_at_least(who, "verified"))

    groups: dict[str, dict[int, bool]] = {}
    author_agent = report.via in AGENT_VIAS
    if counts(report.author_id, author_agent):
        groups.setdefault(release_key(report.release), {})[report.author_id] = author_agent
    for rep in reps:
        agent = rep.via == "agent"
        if rep.account_id != report.author_id and counts(rep.account_id, agent):
            groups.setdefault(release_key(rep.release), {})[rep.account_id] = agent
    best: tuple[str, dict[int, bool]] | None = None
    for key, members in groups.items():
        if len(members) >= needed and (best is None or len(members) > len(best[1])):
            best = (key, members)
    return best


def eligible_reproducers(db: Session, report: Report) -> set[int]:
    agents_count = bool(settings.get(db, "verify.agent_counts"))
    out: set[int] = set()
    for rep in db.scalars(select(Reproduction).where(Reproduction.report_id == report.id)):
        who = db.get(Account, rep.account_id)
        if who is None or who.role == "banned" or rep.account_id == report.author_id:
            continue
        if rep.via != "agent" or (agents_count and activity.is_at_least(who, "verified")):
            out.add(rep.account_id)
    return out


def mark_verified(ctx: Ctx, report: Report, via: str, reproducers: set[int], note: str, actor_id: int | None) -> None:
    before = report.status
    report.status = "verified"
    report.status_note = note
    report.verified_at = now()
    report.verified_via = via
    ctx.db.add(StatusChange(report_id=report.id, account_id=actor_id, from_status=before, to_status="verified", note=note))
    ctx.db.flush()
    target = ref(report)
    hooks.fire("report.status", ctx, report=report, before=before, after="verified")
    hooks.fire("report.verified", ctx, report=report)
    award_once(ctx, report.author_id, "report_verified", target)
    for account_id in sorted(reproducers):
        award_once(ctx, account_id, "reproduction_counted", target)
    data = {"title": report.title, "via": via}
    activity.record(ctx, "report.verified", target=target, product=report.product_id, data=data, public=not report.hidden)
    activity.notify(ctx, report.author_id, "report.verified", target=target, data=data)
    activity.notify_followers(ctx, target, "report.verified", data=data, skip={report.author_id})
    emit(ctx, report, "verified")


def maybe_verify(ctx: Ctx, report: Report) -> bool:
    if report.kind != "bug" or report.status not in VERIFIABLE or report.hidden:
        return False
    found = consensus(ctx.db, report)
    if found is None:
        return False
    release, members = found
    via = "agent" if any(members.values()) else "reproductions"
    shown = next((r.release for r in ctx.db.scalars(select(Reproduction).where(Reproduction.report_id == report.id))
                  if release_key(r.release) == release and r.release), None) or report.release or release
    note = f"Verified by {len(members)} independent accounts" + (f" on {shown}" if shown else "")
    mark_verified(ctx, report, via, {a for a in members if a != report.author_id}, note, None)
    return True


def change_status(ctx: Ctx, report: Report, status: str, note: str = "", fixed_in: str | None = None, duplicate_of: int | None = None) -> None:
    before = report.status
    report.status = status
    report.status_note = note
    if status in KEEPS_FIX:
        if fixed_in:
            report.fixed_in = fixed_in
    else:
        report.fixed_in = None
    report.duplicate_of = duplicate_of if status == "duplicate" else None
    ctx.db.add(StatusChange(report_id=report.id, account_id=ctx.account_id, from_status=before, to_status=status, note=note))
    ctx.db.flush()
    target = ref(report)
    hooks.fire("report.status", ctx, report=report, before=before, after=status)
    if report.kind in ("feature", "idea") and status in ACCEPTED:
        award_once(ctx, report.author_id, "feature_accepted", target)
    data: dict[str, Any] = {"title": report.title, "from": before, "to": status, "fixed_in": report.fixed_in}
    activity.record(ctx, "report.status", target=target, product=report.product_id, data=data, public=not report.hidden)
    data["note"] = note[:280]
    if report.duplicate_of:
        data["duplicate_of"] = report.duplicate_of
    activity.notify(ctx, report.author_id, "report.status", target=target, data=data)
    activity.notify_followers(ctx, target, "report.status", data=data, skip={report.author_id})
    emit(ctx, report, "status")


def refresh_comments(db: Session, target: str) -> Report | None:
    kind, _, key = target.partition(":")
    if kind != "report" or not key.isdigit():
        return None
    report = db.get(Report, int(key))
    if report is None:
        return None
    report.comments_count = int(db.scalar(select(func.count(Comment.id)).where(Comment.target == target, Comment.body != "",
                                                                                  Comment.hidden.is_(False))) or 0)
    return report


def replies_of(db: Session, comment_id: int) -> int:
    return int(db.scalar(select(func.count(Comment.id)).where(Comment.parent_id == comment_id)) or 0)


def close_flags(ctx: Ctx, target: str, status: str, note: str) -> None:
    ctx.db.execute(update(Flag).where(Flag.target == target, Flag.status == "open")
                   .values(status=status, resolved_by=ctx.account_id, resolved_at=now(), note=note))


def remove_comment(ctx: Ctx, comment: Comment, note: str = "Deleted") -> None:
    target = comment.target
    if comment.parent_id is None and replies_of(ctx.db, comment.id):
        comment.body = ""
        comment.edited_at = now()
        close_flags(ctx, f"comment:{comment.id}", "actioned", note)
        ctx.emit("comment", target=target, id=comment.id, action="deleted")
    else:
        parent_id = comment.parent_id
        gone = comment.id
        ctx.db.delete(comment)
        ctx.db.flush()
        close_flags(ctx, f"comment:{gone}", "actioned", note)
        ctx.emit("comment", target=target, id=gone, action="deleted")
        parent = ctx.db.get(Comment, parent_id) if parent_id is not None else None
        if parent is not None and not parent.body and not replies_of(ctx.db, parent.id):
            ctx.db.delete(parent)
            ctx.db.flush()
            close_flags(ctx, f"comment:{parent_id}", "actioned", note)
            ctx.emit("comment", target=target, id=parent_id, action="deleted")
    report = refresh_comments(ctx.db, target)
    if report is not None:
        emit(ctx, report, "commented")


def hide(ctx: Ctx, target: str, hidden: bool = True) -> int | None:
    kind, _, key = target.partition(":")
    if not key.isdigit():
        return None
    if kind == "report":
        report = ctx.db.get(Report, int(key))
        if report is None:
            return None
        report.hidden = hidden
        emit(ctx, report, "hidden" if hidden else "updated")
        return report.author_id
    if kind == "comment":
        comment = ctx.db.get(Comment, int(key))
        if comment is None:
            return None
        comment.hidden = hidden
        ctx.emit("comment", target=comment.target, id=comment.id, action="hidden" if hidden else "edited")
        report = refresh_comments(ctx.db, comment.target)
        if report is not None:
            emit(ctx, report, "commented")
        return comment.account_id
    if kind == "poll":
        poll = ctx.db.get(Poll, int(key))
        if poll is None:
            return None
        poll.hidden = hidden
        ctx.emit("poll", id=poll.id, action="hidden" if hidden else "updated", ballots=poll.ballots_count or 0)
        return poll.created_by
    return None


def similar(db: Session, title: str, *, product: str | None = None, site: str | None = None, kind: str | None = None,
            exclude: int | None = None, limit: int = 5) -> list[dict[str, Any]]:
    extra: set[str] = set()
    if product:
        extra |= words(product)
        found = db.get(Product, product)
        if found is not None:
            extra |= words(found.name)
    if site:
        extra |= words(site)
    want = tokens(title, extra)
    if not want:
        return []
    q = select(Report.id, Report.kind, Report.title, Report.status, Report.product_id).where(Report.hidden.is_(False), Report.status.not_in(SETTLED))
    if product:
        q = q.where(Report.product_id == product)
    elif site:
        q = q.where(Report.site == site)
    if kind:
        q = q.where(Report.kind.in_(KIND_GROUPS.get(kind, (kind,))))
    if exclude is not None:
        q = q.where(Report.id != exclude)
    scored: list[tuple[float, int, dict[str, Any]]] = []
    for rid, rkind, rtitle, rstatus, rproduct in db.execute(q.order_by(Report.id.desc()).limit(3000)):
        score = jaccard(want, tokens(rtitle, extra))
        if score >= SIMILAR_THRESHOLD:
            scored.append((score, rid, {"id": rid, "kind": rkind, "title": rtitle, "status": rstatus, "product": rproduct}))
    scored.sort(key=lambda item: (-item[0], -item[1]))
    return [item for _, _, item in scored[:limit]]
