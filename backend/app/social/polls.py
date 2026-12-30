from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select, update

from app.core.db import iso, now
from app.engine import activity, settings
from app.engine.commands import CommandError, Ctx
from app.engine.dto import accounts_by_ids, clamp
from app.models.account import RANK
from app.models.parity import Product
from app.models.social import Poll, PollBallot, PollOption
from app.social.follows import ensure


def _when(text: str) -> datetime:
    try:
        value = datetime.fromisoformat(text.strip())
    except ValueError:
        raise CommandError("closes_at must be an ISO date and time such as 2026-11-01T18:00:00Z", 422) from None
    if value.tzinfo is not None:
        value = value.astimezone(UTC).replace(tzinfo=None)
    return value


def _system(ctx: Ctx) -> Ctx:
    return Ctx(db=ctx.db, account=None, via=ctx.via, scopes=None, ip=ctx.ip, client=ctx.client)


def load(ctx: Ctx, poll_id: int) -> Poll:
    poll = ctx.db.get(Poll, poll_id)
    if poll is None or (poll.hidden and not ctx.at_least("maintainer")):
        raise CommandError(f"Poll {poll_id} was not found", 404)
    return poll


def close(ctx: Ctx, poll: Poll, *, auto: bool) -> bool:
    stamp = poll.closes_at if auto and poll.closes_at is not None else now()
    done = ctx.db.execute(update(Poll).where(Poll.id == poll.id, Poll.closed_at.is_(None)).values(closed_at=stamp)
                          .execution_options(synchronize_session=False))
    ctx.db.refresh(poll)
    if done.rowcount != 1:
        return False
    actor = _system(ctx) if auto else ctx
    ref = f"poll:{poll.id}"
    data = {"question": poll.question, "ballots": poll.ballots_count, "auto": auto}
    activity.record(actor, "poll.closed", target=ref, product=poll.product_id, data=data)
    activity.notify_followers(actor, ref, "poll.closed", data=data)
    if actor is not ctx:
        ctx.events.extend(actor.events)
    ctx.emit("poll", id=poll.id, action="closed", ballots=poll.ballots_count)
    return True


def expire(ctx: Ctx, poll: Poll) -> None:
    if poll.closed_at is None and poll.closes_at is not None and poll.closes_at <= now():
        close(ctx, poll, auto=True)


def sweep(ctx: Ctx) -> None:
    due = ctx.db.scalars(select(Poll).where(Poll.closed_at.is_(None), Poll.closes_at.is_not(None), Poll.closes_at <= now())).all()
    for poll in due:
        close(ctx, poll, auto=True)


def visible(ctx: Ctx, poll: Poll, voted: bool) -> bool:
    if ctx.at_least("maintainer") or poll.results_visibility == "always" or poll.closed_at is not None:
        return True
    return poll.results_visibility == "after_vote" and voted


def _count(ctx: Ctx, polls: list[Poll], options: dict[int, list[PollOption]]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {p.id: {"ballots": 0, "votes": defaultdict(int), "points": defaultdict(int)} for p in polls}
    if not out:
        return out
    kinds = {p.id: p.kind for p in polls}
    valid = {pid: {o.id for o in options[pid]} for pid in out}
    rows = ctx.db.execute(select(PollBallot.poll_id, PollBallot.choices).where(PollBallot.poll_id.in_(list(out)))).all()
    for poll_id, choices in rows:
        picks = [c for c in (choices or []) if c in valid[poll_id]]
        if not picks:
            continue
        res = out[poll_id]
        res["ballots"] += 1
        if kinds[poll_id] == "ranked":
            n = len(valid[poll_id])
            res["votes"][picks[0]] += 1
            for rank, oid in enumerate(picks):
                res["points"][oid] += n - rank
        else:
            for oid in picks:
                res["votes"][oid] += 1
    return out


def _dto(poll: Poll, opts: list[PollOption], counts: dict[str, Any] | None, mine: list[int] | None, author: dict | None) -> dict[str, Any]:
    ranked = poll.kind == "ranked"
    items: list[dict[str, Any]] = []
    total_points = sum(counts["points"].values()) if counts else 0
    for opt in opts:
        item: dict[str, Any] = {"id": opt.id, "label": opt.label, "position": opt.position}
        if counts is not None:
            votes = counts["votes"].get(opt.id, 0)
            item["votes"] = votes
            if ranked:
                points = counts["points"].get(opt.id, 0)
                item["points"] = points
                item["share"] = round(points * 100 / total_points, 1) if total_points else 0.0
            else:
                item["share"] = round(votes * 100 / counts["ballots"], 1) if counts["ballots"] else 0.0
        items.append(item)
    return {
        "id": poll.id, "question": poll.question, "description": poll.description or "", "kind": poll.kind, "scope": poll.scope,
        "product": poll.product_id, "site": poll.site, "official": bool(poll.official), "results_visibility": poll.results_visibility,
        "max_choices": poll.max_choices, "created_by": author, "created_at": iso(poll.created_at), "closes_at": iso(poll.closes_at),
        "closed_at": iso(poll.closed_at), "open": poll.closed_at is None, "ballots": poll.ballots_count, "options": items,
        "results_visible": counts is not None, "mine": list(mine) if mine is not None else None,
    }


def dtos(ctx: Ctx, polls: list[Poll]) -> list[dict[str, Any]]:
    if not polls:
        return []
    ids = [p.id for p in polls]
    options: dict[int, list[PollOption]] = defaultdict(list)
    for opt in ctx.db.scalars(select(PollOption).where(PollOption.poll_id.in_(ids)).order_by(PollOption.poll_id, PollOption.position, PollOption.id)):
        options[opt.poll_id].append(opt)
    mine: dict[int, list[int]] = {}
    if ctx.account is not None:
        mine = {pid: list(choices or []) for pid, choices in
                ctx.db.execute(select(PollBallot.poll_id, PollBallot.choices).where(PollBallot.account_id == ctx.account.id, PollBallot.poll_id.in_(ids)))}
    shown = [p for p in polls if visible(ctx, p, p.id in mine)]
    counts = _count(ctx, shown, options)
    authors = accounts_by_ids(ctx.db, {p.created_by for p in polls})
    return [_dto(p, options[p.id], counts.get(p.id), mine.get(p.id), authors.get(p.created_by)) for p in polls]


def dto(ctx: Ctx, poll: Poll) -> dict[str, Any]:
    return dtos(ctx, [poll])[0]


def create(ctx: Ctx, question: str, options: list, kind: str, description: str | None, product: str | None, site: str | None,
           closes_at: str | None, results_visibility: str | None, max_choices: int | None, official: bool | None) -> dict[str, Any]:
    least = settings.get(ctx.db, "polls.min_role")
    account = ctx.require(least if least in RANK and least not in ("banned", "visitor") else "tester", own=True)
    if official and not ctx.at_least("maintainer"):
        raise CommandError("Only maintainers can start an official poll", 403)
    text = " ".join(question.split())
    if len(text) < 3:
        raise CommandError("Write the question you want to ask", 422)
    if any(not isinstance(o, str) for o in options):
        raise CommandError("options are a list of answer labels", 422)
    labels = [" ".join(o.split()) for o in options]
    if not 2 <= len(labels) <= 10:
        raise CommandError("A poll needs 2 to 10 options", 422)
    if any(not label for label in labels):
        raise CommandError("Every option needs a label", 422)
    if any(len(label) > 160 for label in labels):
        raise CommandError("Keep each option under 160 characters", 422)
    if len({label.casefold() for label in labels}) != len(labels):
        raise CommandError("Each option must be different", 422)
    if product and site:
        raise CommandError("A poll is about one app or one site, not both", 422)
    if product and ctx.db.get(Product, product) is None:
        raise CommandError(f"There is no app called {product}", 404)
    closes = _when(closes_at) if closes_at else None
    if closes is not None and closes <= now():
        raise CommandError("closes_at must be in the future", 422)
    if max_choices is not None:
        if kind != "multiple":
            raise CommandError("max_choices applies only to multiple choice polls", 422)
        if not 1 <= max_choices <= len(labels):
            raise CommandError(f"max_choices must be between 1 and {len(labels)}", 422)
    poll = Poll(question=text, description=(description or "").strip(), kind=kind, scope="product" if product else "site" if site else "family",
                product_id=product or None, site=site or None, official=bool(official), results_visibility=results_visibility or "after_vote",
                max_choices=max_choices, created_by=account.id, closes_at=closes, ballots_count=0)
    ctx.db.add(poll)
    ctx.db.flush()
    for position, label in enumerate(labels):
        ctx.db.add(PollOption(poll_id=poll.id, label=label, position=position))
    ref = f"poll:{poll.id}"
    activity.record(ctx, "poll.created", target=ref, product=poll.product_id, data={"question": poll.question, "kind": kind, "official": poll.official})
    ensure(ctx.db, account.id, ref)
    ctx.emit("poll", id=poll.id, action="created", ballots=0)
    return dto(ctx, poll)


def vote(ctx: Ctx, poll_id: int, choices: list) -> dict[str, Any]:
    account = ctx.require("tester")
    poll = load(ctx, poll_id)
    expire(ctx, poll)
    if poll.closed_at is not None:
        raise CommandError("This poll is closed", 409)
    opts = ctx.db.scalars(select(PollOption).where(PollOption.poll_id == poll.id).order_by(PollOption.position, PollOption.id)).all()
    ids = {o.id for o in opts}
    if any(not isinstance(c, int) or isinstance(c, bool) for c in choices):
        raise CommandError("choices are option ids from the poll", 422)
    if not choices:
        raise CommandError("Choose at least one option", 422)
    if len(set(choices)) != len(choices):
        raise CommandError("Each option can be chosen once", 422)
    unknown = [c for c in choices if c not in ids]
    if unknown:
        raise CommandError(f"Option {unknown[0]} is not part of this poll", 422)
    if poll.kind == "single" and len(choices) != 1:
        raise CommandError("Choose one option", 422)
    if poll.kind == "multiple":
        limit = poll.max_choices or len(opts)
        if len(choices) > limit:
            raise CommandError(f"Choose up to {limit} options", 422)
    ballot = ctx.db.scalars(select(PollBallot).where(PollBallot.poll_id == poll.id, PollBallot.account_id == account.id)).one_or_none()
    if ballot is None:
        ballot = PollBallot(poll_id=poll.id, account_id=account.id, choices=list(choices))
        ctx.db.add(ballot)
    else:
        ballot.choices = list(choices)
    ctx.db.flush()
    poll.ballots_count = int(ctx.db.scalar(select(func.count(PollBallot.id)).where(PollBallot.poll_id == poll.id)) or 0)
    ctx.db.flush()
    ctx.emit("poll", id=poll.id, action="voted", ballots=poll.ballots_count)
    return dto(ctx, poll)


def close_cmd(ctx: Ctx, poll_id: int) -> dict[str, Any]:
    account = ctx.require("tester")
    poll = load(ctx, poll_id)
    if poll.created_by != account.id and not ctx.at_least("maintainer"):
        raise CommandError("Only the person who started this poll or a maintainer can close it", 403)
    expire(ctx, poll)
    if poll.closed_at is not None or not close(ctx, poll, auto=False):
        raise CommandError("This poll is already closed", 409)
    return dto(ctx, poll)


def get(ctx: Ctx, poll_id: int) -> dict[str, Any]:
    poll = load(ctx, poll_id)
    expire(ctx, poll)
    return dto(ctx, poll)


def listing(ctx: Ctx, status: str | None, scope: str | None, product: str | None, cursor: int | None, limit: int | None) -> dict[str, Any]:
    sweep(ctx)
    size = clamp(limit, 1, 50, 20)
    query = select(Poll)
    if not ctx.at_least("maintainer"):
        query = query.where(Poll.hidden.is_(False))
    chosen = status or "open"
    if chosen == "open":
        query = query.where(Poll.closed_at.is_(None))
    elif chosen == "closed":
        query = query.where(Poll.closed_at.is_not(None))
    if scope:
        query = query.where(Poll.scope == scope)
    if product:
        query = query.where(Poll.product_id == product)
    total = int(ctx.db.scalar(select(func.count()).select_from(query.subquery())) or 0)
    if cursor:
        query = query.where(Poll.id < cursor)
    rows = list(ctx.db.scalars(query.order_by(Poll.id.desc()).limit(size + 1)))
    more = len(rows) > size
    rows = rows[:size]
    return {"items": dtos(ctx, rows), "next": rows[-1].id if more and rows else None, "total": total}
