from collections import defaultdict
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import now
from app.engine import activity, settings
from app.engine.commands import CommandError, Ctx
from app.models.account import Account
from app.models.parity import Row
from app.models.social import ReputationEvent
from app.models.testing import OBSERVED_POINTS, Result, RowVerification, TestSession
from app.testing import scores
from app.testing.signals import relay

Counted = tuple[Result, TestSession]
REVIEW = "review"


def _stamp(result: Result) -> tuple[datetime, int]:
    return (result.updated_at or result.created_at, result.id)


def counts(session: TestSession, account: Account | None, agent_counts: bool) -> bool:
    if not activity.is_at_least(account, "tester"):
        return False
    if session.mode != "agent":
        return True
    return agent_counts and session.status == "finished" and bool(session.transcript_sha256) and activity.is_at_least(account, "verified")


def counted_results(db: Session, row_id: str, release: str) -> list[Counted]:
    query = (select(Result, TestSession).join(TestSession, TestSession.id == Result.session_id)
             .where(Result.row_id == row_id, Result.release == release, Result.observed.in_(list(OBSERVED_POINTS))))
    pairs = [(result, session) for result, session in db.execute(query).all()]
    if not pairs:
        return []
    agent_counts = bool(settings.get(db, "verify.agent_counts"))
    owners = {result.account_id for result, _ in pairs}
    accounts = {a.id: a for a in db.scalars(select(Account).where(Account.id.in_(owners))).all()}
    latest: dict[int, Counted] = {}
    for result, session in pairs:
        if not counts(session, accounts.get(result.account_id), agent_counts):
            continue
        held = latest.get(result.account_id)
        if held is None or _stamp(result) > _stamp(held[0]):
            latest[result.account_id] = (result, session)
    return list(latest.values())


def current(db: Session, row_id: str, release: str) -> RowVerification | None:
    return db.scalars(select(RowVerification).where(RowVerification.row_id == row_id, RowVerification.release == release)).one_or_none()


def _reward(ctx: Ctx, row_id: str, release: str, results: list[Result]) -> None:
    target = f"row:{row_id}"
    note = f"Verified on {release}"
    for account_id in sorted({result.account_id for result in results}):
        held = ctx.db.scalar(select(ReputationEvent.id).where(
            ReputationEvent.account_id == account_id, ReputationEvent.reason == "result_verified",
            ReputationEvent.target == target, ReputationEvent.note == note).limit(1))
        if held is None:
            activity.award(relay(ctx), account_id, "result_verified", target=target, note=note)
            ctx.db.flush()


def pending_reverify(db: Session, product_id: str, release: str) -> list[str]:
    done = set(db.scalars(select(RowVerification.row_id).where(RowVerification.product_id == product_id, RowVerification.release == release)).all())
    earlier = set(db.scalars(select(RowVerification.row_id).where(RowVerification.product_id == product_id, RowVerification.release != release)).all())
    return sorted(earlier - done)


def settle_reverify(ctx: Ctx, product_id: str, release: str) -> None:
    comparison = scores.comparison_of(ctx.db, product_id)
    if comparison is None or not comparison.needs_reverify or comparison.reverify_release != release:
        return
    if pending_reverify(ctx.db, product_id, release):
        return
    comparison.needs_reverify = False
    ctx.emit("comparison", product=product_id, action="updated")


def _announce(ctx: Ctx, row_id: str, release: str, item: RowVerification | None, before: str | None) -> None:
    row = ctx.db.get(Row, row_id)
    if row is None:
        return
    kind = "verified" if item is not None and item.via == REVIEW else "agreed"
    ctx.emit("row", id=row_id, product=row.product_id, action=kind)
    if item is None:
        return
    activity.record(relay(ctx), f"row.{kind}", target=f"row:{row_id}", product=row.product_id,
                    data={"release": release, "observed": item.observed, "via": item.via, "before": before})
    settle_reverify(ctx, row.product_id, release)


def _consensus(db: Session, row_id: str, release: str) -> tuple[str, str, list[Counted]] | None:
    need = max(1, int(settings.get(db, "verify.min_independent")))
    groups: dict[str, list[Counted]] = defaultdict(list)
    for pair in counted_results(db, row_id, release):
        groups[pair[0].observed].append(pair)
    eligible = [(observed, members) for observed, members in groups.items() if len(members) >= need]
    if not eligible:
        return None
    observed, members = max(eligible, key=lambda item: (len(item[1]), max(_stamp(result) for result, _ in item[1])))
    manual = sum(1 for _, session in members if session.mode != "agent")
    return observed, ("consensus" if manual >= need else "agent"), members


def refresh(ctx: Ctx, row_id: str, release: str, announce: bool = True) -> RowVerification | None:
    db = ctx.db
    item = current(db, row_id, release)
    before = item.observed if item is not None else None
    if item is not None and item.via in ("maintainer", REVIEW):
        agreeing = [result for result, _ in counted_results(db, row_id, release) if result.observed == item.observed]
        item.supporting = sorted(result.id for result in agreeing)
        if item.via == REVIEW:
            _reward(ctx, row_id, release, agreeing)
        return item
    found = _consensus(db, row_id, release)
    if found is None:
        if item is not None:
            db.delete(item)
            db.flush()
            if announce:
                _announce(ctx, row_id, release, None, before)
        return None
    observed, via, members = found
    supporting = sorted(result.id for result, _ in members)
    if item is None:
        row = db.get(Row, row_id)
        if row is None:
            return None
        item = RowVerification(row_id=row_id, product_id=row.product_id, release=release, observed=observed, via=via,
                               supporting=supporting, verified_at=now())
        db.add(item)
    else:
        if item.observed != observed:
            item.verified_at = now()
        item.observed = observed
        item.via = via
        item.supporting = supporting
    db.flush()
    if announce and observed != before:
        _announce(ctx, row_id, release, item, before)
    return item


def override(ctx: Ctx, row: Row, release: str, observed: str) -> RowVerification | None:
    db = ctx.db
    item = current(db, row.id, release)
    before = item.observed if item is not None else None
    if observed == "clear":
        if item is None or item.via != "maintainer":
            return item
        db.delete(item)
        db.flush()
        found = refresh(ctx, row.id, release, announce=False)
        _announce(ctx, row.id, release, found, before)
        return found
    before_via = item.via if item is not None else None
    if before_via == REVIEW:
        raise CommandError("A reviewer verified this outcome on formai.tools; take the review back there to change it", 409)
    agreeing = [result for result, _ in counted_results(db, row.id, release) if result.observed == observed]
    supporting = sorted(result.id for result in agreeing)
    if item is None:
        item = RowVerification(row_id=row.id, product_id=row.product_id, release=release, observed=observed, via="maintainer",
                               supporting=supporting, verified_at=now())
        db.add(item)
    else:
        if item.observed != observed or item.via != "maintainer":
            item.verified_at = now()
        item.observed = observed
        item.via = "maintainer"
        item.supporting = supporting
    db.flush()
    if before != observed or before_via != "maintainer":
        _announce(ctx, row.id, release, item, before)
    return item


def reviewed(ctx: Ctx, row_id: str, release: str, observed: str) -> None:
    db = ctx.db
    row = db.get(Row, row_id)
    if row is None or observed not in OBSERVED_POINTS:
        return
    item = current(db, row_id, release)
    if item is not None and item.via == REVIEW and item.observed == observed:
        return
    before = item.observed if item is not None else None
    if item is None:
        item = RowVerification(row_id=row_id, product_id=row.product_id, release=release, observed=observed, via=REVIEW, supporting=[], verified_at=now())
        db.add(item)
    else:
        item.observed, item.via, item.verified_at = observed, REVIEW, now()
    db.flush()
    refresh(ctx, row_id, release)
    _announce(ctx, row_id, release, item, before)


def unreviewed(ctx: Ctx, item: RowVerification) -> None:
    row_id, release, before = item.row_id, item.release, item.observed
    ctx.db.delete(item)
    ctx.db.flush()
    found = refresh(ctx, row_id, release, announce=False)
    _announce(ctx, row_id, release, found, before)
