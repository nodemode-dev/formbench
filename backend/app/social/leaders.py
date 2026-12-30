from typing import Any

from sqlalchemy import and_, func, or_, select

from app.engine.commands import Ctx
from app.engine.dto import account_ref
from app.models.account import Account
from app.models.report import Report
from app.models.testing import Result, RowVerification
from app.social.phrases import count

TOP = 20


def _testers(ctx: Ctx) -> list[dict[str, Any]]:
    verified = dict(ctx.db.execute(
        select(Result.account_id, func.count(Result.id))
        .join(RowVerification, and_(RowVerification.row_id == Result.row_id, RowVerification.release == Result.release,
                                    RowVerification.observed == Result.observed, RowVerification.via == "review"))
        .group_by(Result.account_id)
    ).all())
    query = select(Account).where(Account.role != "banned")
    query = query.where(or_(Account.reputation > 0, Account.id.in_(list(verified)))) if verified else query.where(Account.reputation > 0)
    people = sorted(ctx.db.scalars(query), key=lambda a: (-(a.reputation or 0), -verified.get(a.id, 0), a.handle))[:TOP]
    return [{"account": account_ref(a), "score": a.reputation or 0, "detail": count(verified.get(a.id, 0), "verified result")} for a in people]


def _reporters(ctx: Ctx) -> list[dict[str, Any]]:
    shown = Report.hidden.is_(False)
    good = or_(Report.verified_at.is_not(None), Report.status.in_(("verified", "verified_fixed")))
    verified = dict(ctx.db.execute(select(Report.author_id, func.count(Report.id)).where(shown, good).group_by(Report.author_id)).all())
    if not verified:
        return []
    totals = dict(ctx.db.execute(select(Report.author_id, func.count(Report.id)).where(shown, Report.author_id.in_(list(verified)))
                                 .group_by(Report.author_id)).all())
    people = ctx.db.scalars(select(Account).where(Account.id.in_(list(verified)), Account.role != "banned")).all()
    ranked = sorted(people, key=lambda a: (-verified[a.id], -totals.get(a.id, 0), a.handle))[:TOP]
    return [{"account": account_ref(a), "score": verified[a.id],
             "detail": f"{verified[a.id]:,} of {count(totals.get(a.id, verified[a.id]), 'report')} verified"} for a in ranked]


def people(ctx: Ctx, kind: str) -> list[dict[str, Any]]:
    return _testers(ctx) if kind == "testers" else _reporters(ctx)
