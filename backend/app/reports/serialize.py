from datetime import timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import iso, now
from app.engine import settings, targets
from app.engine.commands import CommandError, Ctx
from app.engine.dto import accounts_by_ids
from app.models.report import Comment, Flag, Report, ReportRow, Reproduction, StatusChange
from app.models.social import Vote
from app.models.ticket import Ticket

HIDDEN_TEXT = "This comment was hidden"


def up_counts(db: Session, refs: list[str]) -> dict[str, int]:
    if not refs:
        return {}
    found = db.execute(select(Vote.target, func.count(Vote.id)).where(Vote.target.in_(refs), Vote.dimension == "up", Vote.value > 0)
                       .group_by(Vote.target)).all()
    return {target: int(count) for target, count in found}


def can_edit_report(ctx: Ctx, report: Report, window_minutes: int | None = None) -> bool:
    if ctx.at_least("maintainer"):
        return True
    if ctx.account_id is None or ctx.account_id != report.author_id or ctx.role == "banned":
        return False
    minutes = int(settings.get(ctx.db, "reports.edit_window_minutes")) if window_minutes is None else window_minutes
    return now() - report.created_at <= timedelta(minutes=minutes)


def report_dtos(ctx: Ctx, reports: list[Report]) -> list[dict[str, Any]]:
    if not reports:
        return []
    db = ctx.db
    ids = [r.id for r in reports]
    authors = accounts_by_ids(db, {r.author_id for r in reports})
    linked: dict[int, list[str]] = {}
    for report_id, row_id in db.execute(select(ReportRow.report_id, ReportRow.row_id).where(ReportRow.report_id.in_(ids)).order_by(ReportRow.row_id)):
        linked.setdefault(report_id, []).append(row_id)
    ups = up_counts(db, [f"report:{i}" for i in ids])
    window = int(settings.get(db, "reports.edit_window_minutes"))
    return [{
        "id": r.id,
        "kind": r.kind,
        "product": r.product_id,
        "site": r.site,
        "title": r.title,
        "body": r.body or "",
        "release": r.release,
        "environment": dict(r.environment or {}),
        "steps": r.steps or "",
        "expected": r.expected or "",
        "actual": r.actual or "",
        "severity": r.severity,
        "status": r.status,
        "status_note": r.status_note or "",
        "fixed_in": r.fixed_in,
        "duplicate_of": r.duplicate_of,
        "author": authors.get(r.author_id),
        "via": r.via,
        "verified_at": iso(r.verified_at),
        "verified_via": r.verified_via,
        "up": ups.get(f"report:{r.id}", 0),
        "reproductions": r.reproductions_count or 0,
        "comments": r.comments_count or 0,
        "rows": linked.get(r.id, []),
        "attachments": [int(a) for a in (r.attachments or [])],
        "created_at": iso(r.created_at),
        "updated_at": iso(r.updated_at),
        "can_edit": can_edit_report(ctx, r, window),
    } for r in reports]


def report_dto(ctx: Ctx, report: Report) -> dict[str, Any]:
    return report_dtos(ctx, [report])[0]


def report_ref(report: Report) -> dict[str, Any]:
    return {"id": report.id, "kind": report.kind, "title": report.title, "status": report.status, "product": report.product_id}


def reproduction_dtos(db: Session, items: list[Reproduction]) -> list[dict[str, Any]]:
    people = accounts_by_ids(db, {r.account_id for r in items})
    return [{"id": r.id, "account": people.get(r.account_id), "release": r.release, "environment": dict(r.environment or {}), "note": r.note or "",
             "via": r.via, "created_at": iso(r.created_at)} for r in items]


def status_change_dtos(db: Session, items: list[StatusChange]) -> list[dict[str, Any]]:
    people = accounts_by_ids(db, {s.account_id for s in items if s.account_id is not None})
    return [{"id": s.id, "account": people.get(s.account_id) if s.account_id is not None else None, "from_status": s.from_status,
             "to_status": s.to_status, "note": s.note or "", "at": iso(s.at)} for s in items]


def ticket_dto(db: Session, ticket: Ticket | None) -> dict[str, Any] | None:
    if ticket is None:
        return None
    people = accounts_by_ids(db, {ticket.created_by} if ticket.created_by is not None else set())
    return {"id": ticket.id, "report": ticket.report_id, "provider": ticket.provider, "repo": ticket.repo, "number": ticket.number, "url": ticket.url,
            "state": ticket.state, "error": ticket.error or "", "created_by": people.get(ticket.created_by) if ticket.created_by is not None else None,
            "created_at": iso(ticket.created_at), "synced_at": iso(ticket.synced_at)}


def comment_dtos(ctx: Ctx, items: list[Comment]) -> list[dict[str, Any]]:
    if not items:
        return []
    people = accounts_by_ids(ctx.db, {c.account_id for c in items})
    ups = up_counts(ctx.db, [f"comment:{c.id}" for c in items])
    moderator = ctx.at_least("maintainer")
    out = []
    for c in items:
        deleted = not c.body
        body = c.body or ""
        if c.hidden and not moderator and not deleted:
            body = HIDDEN_TEXT
        mine = ctx.account_id is not None and ctx.account_id == c.account_id and ctx.role != "banned"
        out.append({"id": c.id, "target": c.target, "parent": c.parent_id, "account": people.get(c.account_id), "body": body,
                    "created_at": iso(c.created_at), "edited_at": iso(c.edited_at), "up": ups.get(f"comment:{c.id}", 0), "hidden": bool(c.hidden),
                    "can_edit": not deleted and (moderator or (mine and not c.hidden))})
    return out


def comment_dto(ctx: Ctx, item: Comment) -> dict[str, Any]:
    return comment_dtos(ctx, [item])[0]


def flag_dtos(db: Session, items: list[Flag]) -> list[dict[str, Any]]:
    people = accounts_by_ids(db, {f.account_id for f in items})
    out = []
    for f in items:
        try:
            found = targets.resolve(db, f.target)
        except CommandError:
            found = None
        out.append({"id": f.id, "target": f.target, "target_title": (found or {}).get("title") or "Removed content",
                    "target_url": (found or {}).get("url") or "", "account": people.get(f.account_id), "reason": f.reason,
                    "status": f.status, "created_at": iso(f.created_at), "note": f.note or ""})
    return out
