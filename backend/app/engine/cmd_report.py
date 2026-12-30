from typing import Any

from sqlalchemy import and_, delete, func, or_, select

from app.core.db import now
from app.engine import activity, hooks, targets
from app.engine.commands import CommandError, Ctx, command
from app.engine.dto import attachment as attachment_dto
from app.models.account import Account
from app.models.core import Attachment
from app.models.parity import Product, Row
from app.models.report import KINDS, SEVERITIES, SITES, STATUSES, Comment, Flag, Report, ReportRow, Reproduction, StatusChange
from app.models.ticket import Ticket
from app.reports import rules, serialize, text
from app.reports.text import clean, line, optional

MAX_ATTACHMENTS = 10
SETTABLE = [s for s in STATUSES if s != "duplicate"]
NEEDS_NOTE = ("roadmap", "wont_fix")
COMMENTABLE = ("report", "row", "product", "poll")
SORTS = ("top", "new", "reproduced", "updated")

REPORT_ID = {"type": "integer", "required": True, "description": "The report id"}
PAGE = {"cursor": {"type": "integer", "description": "The next value from the previous page"},
        "limit": {"type": "integer", "description": "Items per page, 25 by default and at most 100"}}
FIELDS = {
    "body": {"type": "string", "maxLength": 20000, "description": "Markdown details"},
    "release": {"type": "string", "maxLength": 40, "description": "The app version you saw it on; defaults to the app's current release"},
    "environment": {"type": "object", "description": "os, os_version, hardware and notes"},
    "steps": {"type": "string", "maxLength": 10000, "description": "Steps to reproduce"},
    "expected": {"type": "string", "maxLength": 5000},
    "actual": {"type": "string", "maxLength": 5000},
    "severity": {"type": "string", "enum": list(SEVERITIES)},
    "rows": {"type": "array", "items": {"type": "string"}, "description": "Comparison row ids this report concerns, from the same app"},
    "attachments": {"type": "array", "items": {"type": "integer"}, "description": "Attachment ids from POST /api/attachments"},
}


def _is_moderator(ctx: Ctx) -> bool:
    return ctx.at_least("maintainer")


def _visible(ctx: Ctx):
    if _is_moderator(ctx):
        return Report.id > 0
    if ctx.account_id is not None:
        return or_(Report.hidden.is_(False), Report.author_id == ctx.account_id)
    return Report.hidden.is_(False)


def _load(ctx: Ctx, report_id: int) -> Report:
    report = ctx.db.get(Report, report_id)
    if report is None or (report.hidden and not _is_moderator(ctx) and report.author_id != ctx.account_id):
        raise CommandError(f"report {report_id} was not found", 404)
    return report


def _link_rows(ctx: Ctx, report: Report, rows: list) -> None:
    ids = []
    for raw in rows:
        rid = line(str(raw), 48)
        if rid and rid not in ids:
            ids.append(rid)
    if ids:
        if not report.product_id:
            raise CommandError("rows can only be linked on a report about an app", 422)
        found = set(ctx.db.scalars(select(Row.id).where(Row.id.in_(ids), Row.product_id == report.product_id)))
        missing = [i for i in ids if i not in found]
        if missing:
            raise CommandError(f"row {missing[0]} does not belong to {report.product_id}", 422)
    ctx.db.execute(delete(ReportRow).where(ReportRow.report_id == report.id))
    for rid in ids:
        ctx.db.add(ReportRow(report_id=report.id, row_id=rid))


def _link_attachments(ctx: Ctx, report: Report, ids: list) -> None:
    unique = list(dict.fromkeys(int(i) for i in ids))
    if len(unique) > MAX_ATTACHMENTS:
        raise CommandError(f"attach at most {MAX_ATTACHMENTS} files", 422)
    found = {a.id: a for a in ctx.db.scalars(select(Attachment).where(Attachment.id.in_(unique)))} if unique else {}
    for i in unique:
        item = found.get(i)
        if item is None:
            raise CommandError(f"attachment {i} was not found", 404)
        if item.account_id != report.author_id and not _is_moderator(ctx):
            raise CommandError(f"attachment {i} belongs to someone else", 403)
        if item.target in (None, rules.ref(report)):
            item.target = rules.ref(report)
    report.attachments = unique


def _apply(ctx: Ctx, report: Report, data: dict[str, Any]) -> None:
    if "title" in data:
        title = line(data["title"], 200)
        if len(title) < 3:
            raise CommandError("give the report a title of at least 3 characters", 422)
        report.title = title
    if "body" in data:
        report.body = clean(data["body"], 20000)
    if "release" in data:
        report.release = optional(data["release"], 40)
    if "environment" in data:
        report.environment = text.environment(data["environment"])
    if "steps" in data:
        report.steps = clean(data["steps"], 10000)
    if "expected" in data:
        report.expected = clean(data["expected"], 5000)
    if "actual" in data:
        report.actual = clean(data["actual"], 5000)
    if "severity" in data:
        report.severity = data["severity"]
    if "rows" in data:
        _link_rows(ctx, report, data["rows"])
    if "attachments" in data:
        _link_attachments(ctx, report, data["attachments"])


@command("reports.submit", "File a bug, feature request, idea or site feedback",
         {"kind": {"type": "string", "required": True, "enum": list(KINDS)},
          "title": {"type": "string", "required": True, "maxLength": 200},
          "product": {"type": "string", "description": "The app id, for example formvis"},
          "site": {"type": "string", "enum": list(SITES), "description": "For feedback about a website instead of an app"},
          "session": {"type": "integer", "description": "Your test session id, when reporting from a session"}, **FIELDS},
         role="tester", scope="report", tool="submit_report", rate="10/hour",
         when="Use when the person found a problem, wants something added or has feedback, after checking reports.similar for duplicates.")
def submit(ctx: Ctx, kind: str, title: str, product: str | None = None, site: str | None = None, body: str | None = None,
           release: str | None = None, environment: dict | None = None, steps: str | None = None, expected: str | None = None,
           actual: str | None = None, severity: str | None = None, rows: list | None = None, attachments: list | None = None,
           session: int | None = None) -> dict:
    account = ctx.require("tester")
    if not product and not site:
        raise CommandError("say which app (product) or website (site) this is about", 422)
    found = None
    if product:
        found = ctx.db.get(Product, product)
        if found is None:
            raise CommandError(f"there is no app called {product}", 404)
    mode = rules.session_mode(ctx.db, session)
    if session is not None:
        owner = ctx.db.get(rules.TestSession, session)
        if owner is None or owner.account_id != account.id:
            raise CommandError("that test session is not yours", 403)
    report = Report(kind=kind, product_id=product, site=None if product else site, title="x", author_id=account.id,
                    via="agent" if mode == "agent" else ctx.via, session_id=session,
                    release=optional(release, 40) or (found.release_version if found is not None else None))
    _apply(ctx, report, {"title": title, "body": body or "", "environment": environment or {}, "steps": steps or "",
                         "expected": expected or "", "actual": actual or "", "severity": severity})
    ctx.db.add(report)
    ctx.db.flush()
    if rows:
        _link_rows(ctx, report, rows)
    if attachments:
        _link_attachments(ctx, report, attachments)
    close = rules.similar(ctx.db, report.title, product=product, site=report.site, kind=kind, exclude=report.id)
    rules.follow(ctx.db, account.id, rules.ref(report))
    hooks.fire("report.created", ctx, report=report)
    activity.record(ctx, "report.created", target=rules.ref(report), product=product, data={"title": report.title, "kind": kind},
                    public=True)
    rules.emit(ctx, report, "created")
    rules.maybe_verify(ctx, report)
    return {"report": serialize.report_dto(ctx, report), "similar": close}


@command("reports.similar", "Find existing reports that look like a new one",
         {"title": {"type": "string", "required": True, "maxLength": 200}, "product": {"type": "string"},
          "kind": {"type": "string", "enum": list(KINDS)}},
         mutates=False, tool="find_similar_reports",
         when="Use before filing a report, to see whether someone already reported the same problem or request.")
def similar(ctx: Ctx, title: str, product: str | None = None, kind: str | None = None) -> list:
    return rules.similar(ctx.db, line(title, 200), product=product, kind=kind)


@command("reports.list", "List and search reports",
         {"kind": {"type": "string", "enum": list(KINDS)}, "product": {"type": "string"},
          "site": {"type": "string", "enum": list(SITES)},
          "status": {"type": "string", "description": "A status such as open or verified, or active for everything unresolved"},
          "sort": {"type": "string", "enum": list(SORTS), "description": "top by default"},
          "q": {"type": "string", "maxLength": 200, "description": "Words to look for in titles and details"},
          "author": {"type": "string", "description": "An account handle"}, "row": {"type": "string", "description": "A comparison row id"}, **PAGE},
         mutates=False, tool="list_reports",
         when="Use to browse or search bug reports, feature requests and feedback, optionally for one app, status or author.")
def list_reports(ctx: Ctx, kind: str | None = None, product: str | None = None, site: str | None = None, status: str | None = None,
                 sort: str | None = None, q: str | None = None, author: str | None = None, row: str | None = None,
                 cursor: int | None = None, limit: int | None = None) -> dict:
    db = ctx.db
    size = max(1, min(100, int(limit or 25)))
    offset = max(0, int(cursor or 0))
    where = [_visible(ctx)]
    if kind:
        where.append(Report.kind == kind)
    if product:
        where.append(Report.product_id == product)
    if site:
        where.append(Report.site == site)
    if status == "active":
        where.append(Report.status.in_(rules.ACTIVE))
    elif status:
        if status not in STATUSES:
            raise CommandError(f"status must be active or one of {', '.join(STATUSES)}", 422)
        where.append(Report.status == status)
    if author:
        who = db.scalar(select(Account.id).where(Account.handle == author.lstrip("@").lower()))
        where.append(Report.author_id == (who if who is not None else -1))
    if row:
        where.append(Report.id.in_(select(ReportRow.report_id).where(ReportRow.row_id == row)))
    for word in text.words(q or ""):
        like = f"%{word}%"
        where.append(or_(Report.title.ilike(like), Report.body.ilike(like)))
    order = {"new": (Report.id.desc(),), "reproduced": (Report.reproductions_count.desc(), Report.id.desc()),
             "updated": (Report.updated_at.desc(), Report.id.desc())}.get(sort or "top",
                                                                         ((Report.up_count + Report.reproductions_count).desc(), Report.id.desc()))
    total = int(db.scalar(select(func.count(Report.id)).where(and_(*where))) or 0)
    items = list(db.scalars(select(Report).where(and_(*where)).order_by(*order).offset(offset).limit(size + 1)))
    more = len(items) > size
    items = items[:size]
    return {"items": serialize.report_dtos(ctx, items), "next": offset + size if more else None, "total": total}


@command("reports.get", "Read one report with its reproductions, history and attachments",
         {"report": REPORT_ID}, mutates=False, tool="get_report",
         when="Use to read a report in full, including who reproduced it, its status history and any linked rows.")
def get(ctx: Ctx, report: int) -> dict:
    db = ctx.db
    item = _load(ctx, report)
    reps = list(db.scalars(select(Reproduction).where(Reproduction.report_id == item.id).order_by(Reproduction.id)))
    history = list(db.scalars(select(StatusChange).where(StatusChange.report_id == item.id).order_by(StatusChange.id)))
    row_ids = list(db.scalars(select(ReportRow.row_id).where(ReportRow.report_id == item.id)))
    rows = [{"id": r.id, "feature": r.feature, "product": r.product_id} for r in db.scalars(select(Row).where(Row.id.in_(row_ids)))] if row_ids else []
    ids = [int(a) for a in (item.attachments or [])]
    files = {a.id: a for a in db.scalars(select(Attachment).where(Attachment.id.in_(ids)))} if ids else {}
    dupes = list(db.scalars(select(Report).where(Report.duplicate_of == item.id, _visible(ctx)).order_by(Report.id)))
    ticket = db.scalar(select(Ticket).where(Ticket.report_id == item.id).order_by(Ticket.id.desc()).limit(1))
    mine = ctx.account_id is not None and any(r.account_id == ctx.account_id for r in reps)
    return {"report": serialize.report_dto(ctx, item), "rows": rows, "reproductions": serialize.reproduction_dtos(db, reps),
            "history": serialize.status_change_dtos(db, history), "attachments": [attachment_dto(files[i]) for i in ids if i in files],
            "ticket": serialize.ticket_dto(db, ticket), "duplicates": [serialize.report_ref(d) for d in dupes], "mine_reproduced": mine}


@command("reports.update", "Edit a report",
         {"report": REPORT_ID, "title": {"type": "string", "maxLength": 200}, **FIELDS},
         tool="update_report", scope="report",
         when="Use to correct or add detail to a report the person filed recently, or as a maintainer to tidy one.")
def update(ctx: Ctx, report: int, title: str | None = None, body: str | None = None, release: str | None = None,
           environment: dict | None = None, steps: str | None = None, expected: str | None = None, actual: str | None = None,
           severity: str | None = None, rows: list | None = None, attachments: list | None = None) -> dict:
    fields = {k: v for k, v in dict(title=title, body=body, release=release, environment=environment, steps=steps, expected=expected,
                                    actual=actual, severity=severity, rows=rows, attachments=attachments).items() if v is not None}
    item = _load(ctx, report)
    ctx.require("tester")
    if not serialize.can_edit_report(ctx, item):
        raise CommandError("this report can no longer be edited by its author; add a comment instead", 403)
    _apply(ctx, item, fields)
    item.updated_at = now()
    ctx.db.flush()
    rules.emit(ctx, item, "updated")
    return serialize.report_dto(ctx, item)


@command("reports.reproduce", "Confirm that you can reproduce a bug",
         {"report": REPORT_ID, "release": {"type": "string", "maxLength": 40, "description": "The version you tried; defaults to the report's"},
          "environment": {"type": "object", "description": "os, os_version, hardware and notes"},
          "note": {"type": "string", "maxLength": 2000}, "session": {"type": "integer", "description": "Your test session id"}},
         role="tester", scope="test", tool="reproduce_report",
         when="Use after trying a reported bug yourself and seeing it too; enough independent reproductions on one release verify the bug.")
def reproduce(ctx: Ctx, report: int, release: str | None = None, environment: dict | None = None, note: str | None = None,
              session: int | None = None) -> dict:
    account = ctx.require("tester")
    item = _load(ctx, report)
    if item.kind != "bug":
        raise CommandError("only bugs can be reproduced", 409)
    if item.status not in rules.ACTIVE:
        raise CommandError("this report is closed, so it can no longer be reproduced", 409)
    if item.author_id == account.id:
        raise CommandError("you filed this report, so your report already counts", 409)
    if ctx.db.scalar(select(Reproduction.id).where(Reproduction.report_id == item.id, Reproduction.account_id == account.id)) is not None:
        raise CommandError("you already reproduced this bug", 409)
    mode = rules.session_mode(ctx.db, session)
    if session is not None:
        owner = ctx.db.get(rules.TestSession, session)
        if owner is None or owner.account_id != account.id:
            raise CommandError("that test session is not yours", 403)
    via = "agent" if mode == "agent" or ctx.via == "mcp" else "manual"
    rep = Reproduction(report_id=item.id, account_id=account.id, release=optional(release, 40) or item.release,
                       environment=text.environment(environment), note=clean(note, 2000), via=via, session_id=session)
    ctx.db.add(rep)
    ctx.db.flush()
    item.reproductions_count = int(ctx.db.scalar(select(func.count(Reproduction.id)).where(Reproduction.report_id == item.id)) or 0)
    rules.follow(ctx.db, account.id, rules.ref(item))
    data = {"title": item.title, "release": rep.release}
    activity.record(ctx, "report.reproduced", target=rules.ref(item), product=item.product_id, data=data, public=not item.hidden)
    activity.notify(ctx, item.author_id, "report.reproduced", target=rules.ref(item), data=data)
    rules.emit(ctx, item, "reproduced")
    rules.maybe_verify(ctx, item)
    return {"report": serialize.report_dto(ctx, item), "reproduction": serialize.reproduction_dtos(ctx.db, [rep])[0]}


@command("reports.unreproduce", "Withdraw your reproduction of a bug", {"report": REPORT_ID},
         role="tester", scope="test", tool="unreproduce_report",
         when="Use when the person finds they cannot reproduce a bug after all and wants to take back their confirmation.")
def unreproduce(ctx: Ctx, report: int) -> dict:
    account = ctx.require("tester")
    item = _load(ctx, report)
    rep = ctx.db.scalar(select(Reproduction).where(Reproduction.report_id == item.id, Reproduction.account_id == account.id))
    if rep is None:
        raise CommandError("you have not reproduced this bug", 409)
    ctx.db.delete(rep)
    ctx.db.flush()
    item.reproductions_count = int(ctx.db.scalar(select(func.count(Reproduction.id)).where(Reproduction.report_id == item.id)) or 0)
    rules.emit(ctx, item, "reproduced")
    return serialize.report_dto(ctx, item)


@command("reports.set_status", "Change a report's status",
         {"report": REPORT_ID, "status": {"type": "string", "required": True, "enum": SETTABLE},
          "note": {"type": "string", "maxLength": 1000, "description": "Required for roadmap and wont_fix"},
          "fixed_in": {"type": "string", "maxLength": 40, "description": "The release containing the fix, with fixed"}},
         role="maintainer", scope="maintain", own=True, tool="set_report_status",
         when="Use as a maintainer to triage a report, mark it in progress, fixed, roadmap, wont_fix or closed.")
def set_status(ctx: Ctx, report: int, status: str, note: str | None = None, fixed_in: str | None = None) -> dict:
    ctx.require("maintainer", own=status != "verified")
    item = _load(ctx, report)
    reason = clean(note, 1000)
    if status in NEEDS_NOTE and not reason:
        raise CommandError(f"give a reason when moving a report to {status}", 422)
    if status == item.status:
        raise CommandError(f"this report is already {status}", 409)
    if status == "fixed" and not (optional(fixed_in, 40) or item.fixed_in):
        raise CommandError("say which release contains the fix (fixed_in)", 422)
    if status == "verified":
        rules.mark_verified(ctx, item, "maintainer", rules.eligible_reproducers(ctx.db, item), reason or "Verified by a maintainer", ctx.account_id)
    else:
        rules.change_status(ctx, item, status, reason, optional(fixed_in, 40))
    return serialize.report_dto(ctx, item)


@command("reports.mark_duplicate", "Mark a report as a duplicate of another",
         {"report": REPORT_ID, "of": {"type": "integer", "required": True, "description": "The id of the original report"}},
         role="maintainer", scope="maintain", tool="mark_report_duplicate",
         when="Use as a maintainer when a report repeats an earlier one.")
def mark_duplicate(ctx: Ctx, report: int, of: int) -> dict:
    ctx.require("maintainer")
    item = _load(ctx, report)
    original = _load(ctx, of)
    if original.id == item.id:
        raise CommandError("a report cannot duplicate itself", 422)
    if original.status == "duplicate":
        raise CommandError("that report is itself a duplicate; point at the original", 409)
    rules.change_status(ctx, item, "duplicate", f"Duplicate of #{original.id}", duplicate_of=original.id)
    return serialize.report_dto(ctx, item)


@command("reports.verify", "Verify a bug as a maintainer", {"report": REPORT_ID},
         role="maintainer", scope="maintain", tool="verify_report",
         when="Use as a maintainer to confirm a bug is real without waiting for independent reproductions.")
def verify(ctx: Ctx, report: int) -> dict:
    ctx.require("maintainer")
    item = _load(ctx, report)
    if item.kind != "bug":
        raise CommandError("only bugs can be verified", 409)
    if item.status not in rules.VERIFIABLE:
        raise CommandError(f"a {item.status} report cannot be verified", 409)
    rules.mark_verified(ctx, item, "maintainer", rules.eligible_reproducers(ctx.db, item), "Verified by a maintainer", ctx.account_id)
    return serialize.report_dto(ctx, item)


@command("reports.counts", "Count reports per app, and open reports per row",
         {"product": {"type": "string", "description": "An app id; adds per-row counts"}},
         mutates=False, tool="count_reports",
         when="Use to see how many open bugs, verified bugs and requested features each app has, or which rows have open bugs.")
def counts(ctx: Ctx, product: str | None = None) -> dict:
    db = ctx.db
    out: dict[str, dict[str, int]] = {pid: {"open_bugs": 0, "verified_bugs": 0, "features": 0, "total": 0} for pid in db.scalars(select(Product.id))}
    live = Report.hidden.is_(False)
    for pid, kind, status, n in db.execute(select(Report.product_id, Report.kind, Report.status, func.count(Report.id))
                                           .where(live, Report.product_id.is_not(None)).group_by(Report.product_id, Report.kind, Report.status)):
        slot = out.setdefault(pid, {"open_bugs": 0, "verified_bugs": 0, "features": 0, "total": 0})
        slot["total"] += n
        if kind == "bug" and status in rules.OPEN:
            slot["open_bugs"] += n
            if status == "verified":
                slot["verified_bugs"] += n
        elif kind in ("feature", "idea") and status in rules.ACTIVE + ("roadmap",):
            slot["features"] += n
    result: dict[str, Any] = {"products": out}
    if product:
        result["rows"] = {rid: int(n) for rid, n in db.execute(
            select(ReportRow.row_id, func.count(Report.id)).join(Report, Report.id == ReportRow.report_id)
            .where(live, Report.product_id == product, Report.kind == "bug", Report.status.in_(rules.OPEN)).group_by(ReportRow.row_id))}
    return result


@command("comments.list", "Read the comments on a report, row, app or poll",
         {"target": {"type": "string", "required": True, "description": "A reference such as report:12"}},
         mutates=False, tool="list_comments",
         when="Use to read the discussion under a report or other item, oldest first.")
def comments_list(ctx: Ctx, target: str) -> list:
    ref = _target(ctx, target)
    items = list(ctx.db.scalars(select(Comment).where(Comment.target == ref).order_by(Comment.id)))
    if not _is_moderator(ctx):
        items = [c for c in items if not (c.hidden and c.account_id != ctx.account_id and not c.body)]
    return serialize.comment_dtos(ctx, items)


def _target(ctx: Ctx, target: str) -> str:
    kind, key = targets.parse(target)
    if kind not in COMMENTABLE:
        raise CommandError(f"comments are not available on {kind} targets", 422)
    found = targets.require(ctx.db, f"{kind}:{key}")
    if found.get("hidden") and not _is_moderator(ctx) and found.get("owner") != ctx.account_id:
        raise CommandError(f"{kind}:{key} was not found", 404)
    return f"{kind}:{key}"


@command("comments.add", "Comment on a report, row, app or poll",
         {"target": {"type": "string", "required": True, "description": "A reference such as report:12"},
          "body": {"type": "string", "required": True, "maxLength": 10000, "description": "Markdown; @handle mentions notify people"},
          "parent": {"type": "integer", "description": "The comment id you are replying to"}},
         role="tester", scope="report", tool="add_comment", rate="30/hour",
         when="Use to add to the discussion on a report, row, app or poll, or to reply to another comment.")
def comments_add(ctx: Ctx, target: str, body: str, parent: int | None = None) -> dict:
    account = ctx.require("tester")
    ref = _target(ctx, target)
    content = clean(body, 10000)
    if not content:
        raise CommandError("write something to say", 422)
    parent_id = None
    replied = None
    if parent is not None:
        replied = ctx.db.get(Comment, parent)
        if replied is None or replied.target != ref or not replied.body:
            raise CommandError("the comment you are replying to was not found", 404)
        parent_id = replied.parent_id or replied.id
    item = Comment(target=ref, account_id=account.id, parent_id=parent_id, body=content)
    ctx.db.add(item)
    ctx.db.flush()
    found = targets.require(ctx.db, ref)
    rules.follow(ctx.db, account.id, ref)
    data = {"title": found.get("title"), "comment": item.id, "excerpt": content[:200]}
    told = {account.id}
    for handle in text.mentions(content):
        who = ctx.db.scalar(select(Account).where(Account.handle == handle))
        if who is not None and who.id not in told:
            told.add(who.id)
            activity.notify(ctx, who.id, "comment.mention", target=ref, data=data)
    for person in (found.get("owner"), replied.account_id if replied is not None else None):
        if person is not None and person not in told:
            told.add(person)
            activity.notify(ctx, person, "comment.added", target=ref, data=data)
    activity.notify_followers(ctx, ref, "comment.added", data=data, skip=told)
    activity.record(ctx, "comment.added", target=ref, product=found.get("product"), data=data, public=not found.get("hidden"))
    ctx.emit("comment", target=ref, id=item.id, action="added")
    report = rules.refresh_comments(ctx.db, ref)
    if report is not None:
        rules.emit(ctx, report, "commented")
    return serialize.comment_dto(ctx, item)


def _own_comment(ctx: Ctx, comment: int) -> Comment:
    ctx.require("tester")
    item = ctx.db.get(Comment, comment)
    if item is None or not item.body:
        raise CommandError("that comment was not found", 404)
    if item.account_id != ctx.account_id and not _is_moderator(ctx):
        raise CommandError("only the author or a maintainer can change a comment", 403)
    return item


@command("comments.edit", "Edit a comment",
         {"comment": {"type": "integer", "required": True}, "body": {"type": "string", "required": True, "maxLength": 10000}},
         role="tester", scope="report", tool="edit_comment", when="Use to fix a typo or add to a comment the person wrote.")
def comments_edit(ctx: Ctx, comment: int, body: str) -> dict:
    item = _own_comment(ctx, comment)
    content = clean(body, 10000)
    if not content:
        raise CommandError("a comment cannot be empty; delete it instead", 422)
    item.body = content
    item.edited_at = now()
    ctx.db.flush()
    ctx.emit("comment", target=item.target, id=item.id, action="edited")
    return serialize.comment_dto(ctx, item)


@command("comments.delete", "Delete a comment", {"comment": {"type": "integer", "required": True}},
         role="tester", scope="report", tool="delete_comment", when="Use to remove a comment the person wrote, or as a maintainer to remove one.")
def comments_delete(ctx: Ctx, comment: int) -> dict:
    item = _own_comment(ctx, comment)
    rules.remove_comment(ctx, item)
    return {"ok": True}


@command("flags.create", "Report a report or comment to the maintainers",
         {"target": {"type": "string", "required": True, "description": "report:12, comment:5 or poll:3"},
          "reason": {"type": "string", "required": True, "maxLength": 1000}},
         role="tester", scope="report", tool="flag_content", rate="30/hour",
         when="Use when content is spam, abusive or otherwise needs a maintainer to look at it.")
def flags_create(ctx: Ctx, target: str, reason: str) -> dict:
    account = ctx.require("tester")
    kind, key = targets.parse(target)
    if kind not in ("report", "comment", "poll"):
        raise CommandError("only reports, comments and polls can be flagged", 422)
    found = targets.require(ctx.db, f"{kind}:{key}")
    if found.get("owner") == account.id:
        raise CommandError("you cannot flag your own content", 409)
    why = clean(reason, 1000)
    if not why:
        raise CommandError("say why you are flagging this", 422)
    ref = f"{kind}:{key}"
    if ctx.db.scalar(select(Flag.id).where(Flag.target == ref, Flag.account_id == account.id, Flag.status == "open")) is not None:
        raise CommandError("you already flagged this", 409)
    ctx.db.add(Flag(target=ref, account_id=account.id, reason=why))
    ctx.db.flush()
    return {"ok": True}


@command("flags.list", "List flagged content", {"status": {"type": "string", "enum": ["open", "dismissed", "actioned"], "description": "open by default"}},
         mutates=False, role="maintainer", scope="maintain", tool="list_flags", when="Use as a maintainer to review content people flagged.")
def flags_list(ctx: Ctx, status: str | None = None) -> list:
    ctx.require("maintainer")
    items = list(ctx.db.scalars(select(Flag).where(Flag.status == (status or "open")).order_by(Flag.id.desc()).limit(200)))
    return serialize.flag_dtos(ctx.db, items)


@command("flags.resolve", "Resolve a flag",
         {"flag": {"type": "integer", "required": True}, "action": {"type": "string", "required": True, "enum": ["dismiss", "hide", "delete"]},
          "note": {"type": "string", "maxLength": 1000}},
         role="maintainer", scope="maintain", tool="resolve_flag",
         when="Use as a maintainer to dismiss a flag, hide the flagged content, or delete it.")
def flags_resolve(ctx: Ctx, flag: int, action: str, note: str | None = None) -> dict:
    ctx.require("maintainer")
    item = ctx.db.get(Flag, flag)
    if item is None:
        raise CommandError("that flag was not found", 404)
    why = clean(note, 1000)
    kind, _, key = item.target.partition(":")
    if action == "dismiss":
        rules.close_flags(ctx, item.target, "dismissed", why)
    else:
        owner = None
        if action == "delete" and kind == "comment" and key.isdigit():
            gone = ctx.db.get(Comment, int(key))
            if gone is not None:
                owner = gone.account_id
                rules.remove_comment(ctx, gone, why or "Deleted")
        elif action == "delete" and kind == "report" and key.isdigit():
            gone = ctx.db.get(Report, int(key))
            if gone is not None:
                owner = gone.author_id
                ctx.db.delete(gone)
        else:
            owner = rules.hide(ctx, item.target)
        rules.close_flags(ctx, item.target, "actioned", why)
        activity.award(ctx, owner, "content_removed", target=item.target, note=why)
    ctx.db.flush()
    ctx.db.refresh(item)
    return serialize.flag_dtos(ctx.db, [item])[0]


@command("attachments.get", "Read attachment details",
         {"ids": {"type": "array", "required": True, "items": {"type": "integer"}}}, mutates=False, tool="get_attachments",
         when="Use to get the file names, types, sizes and download links for attachment ids found on a report.")
def attachments_get(ctx: Ctx, ids: list) -> list:
    wanted = [int(i) for i in ids[:100]]
    found = {a.id: a for a in ctx.db.scalars(select(Attachment).where(Attachment.id.in_(wanted)))} if wanted else {}
    return [attachment_dto(found[i]) for i in wanted if i in found]
