import hashlib
from typing import Any

from sqlalchemy import func, select, update

from app.core.db import now
from app.engine import activity, hooks
from app.engine.commands import CommandError, Ctx, command
from app.engine.dto import accounts_by_ids, clamp
from app.models.account import Account
from app.models.core import Attachment
from app.models.parity import GRADES, Product, Row
from app.models.testing import MODES, OBSERVED, OBSERVED_POINTS, Result, TestSession
from app.submissions import submission_file
from app.submissions.submission_file import MAX_SUGGESTION, SUGGESTIONS
from app.testing import dto, scope, scores, verify
from app.testing.releases import flag_reverify
from app.testing.signals import relay

HOOKS = {"release.published": flag_reverify}
TRANSCRIPT_CAP = 200 * 1024
ENVIRONMENT = {"os": 40, "os_version": 60, "hardware": 160, "notes": 1000}
STATUSES = ("open", "finished", "abandoned")
OUTCOMES = list(OBSERVED_POINTS)
SUGGESTION = {"type": "object", "description": "{kind, text}: what the app or the check should do differently, on any outcome, up to 1000 characters. kind is improve (how this "
              "should work), setting (a setting or field that should exist), grade (the official grade looks wrong) or check (the check itself is unclear or wrong). "
              "An empty text takes a suggestion back.",
              "properties": {"kind": {"type": "string", "enum": list(SUGGESTIONS)}, "text": {"type": "string", "maxLength": MAX_SUGGESTION}}}


def _plain(value: str | None, prefix: str) -> str:
    text = (value or "").strip()
    return text[len(prefix):] if text.startswith(prefix) else text


def _release(value: str | None) -> str | None:
    text = (value or "").strip()
    if len(text) > 1 and text[0] in "vV" and text[1].isdigit():
        text = text[1:]
    return text or None


def _product(ctx: Ctx, ref: str) -> Product:
    pid = _plain(ref, "product:")
    item = ctx.db.get(Product, pid)
    if item is None:
        raise CommandError(f"There is no app called {pid}", 404)
    return item


def _row(ctx: Ctx, ref: str) -> Row:
    rid = _plain(ref, "row:")
    item = ctx.db.get(Row, rid)
    if item is None:
        raise CommandError(f"Capability {rid} was not found", 404)
    return item


def _session(ctx: Ctx, session_id: int) -> TestSession:
    item = ctx.db.get(TestSession, session_id)
    if item is None:
        raise CommandError(f"Test session {session_id} was not found", 404)
    return item


def _own_open(ctx: Ctx, session_id: int) -> tuple[Account, TestSession]:
    account = ctx.require("tester")
    item = _session(ctx, session_id)
    if item.account_id != account.id:
        raise CommandError("Only the person who started this session can change it", 403)
    ctx.db.execute(update(TestSession).where(TestSession.id == item.id).values(rows_total=TestSession.rows_total))
    ctx.db.refresh(item)
    if item.status != "open":
        raise CommandError(f"This session is {item.status}; start a new session to record more", 409)
    return account, item


def _environment(raw: dict | None) -> dict[str, str]:
    out: dict[str, str] = {}
    for key, cap in ENVIRONMENT.items():
        value = (raw or {}).get(key)
        if isinstance(value, (str, int, float)) and not isinstance(value, bool) and str(value).strip():
            out[key] = str(value).strip()[:cap]
    return out


def _agent(ctx: Ctx, raw: dict | None) -> dict[str, str]:
    out: dict[str, str] = {}
    for key in ("client", "model"):
        value = (raw or {}).get(key)
        if isinstance(value, str) and value.strip():
            out[key] = value.strip()[:80]
    if "client" not in out and ctx.client and ctx.client != "window":
        out["client"] = ctx.client[:80]
    return out


def _suggestion(raw: dict) -> dict[str, str]:
    unknown = sorted(set(raw) - {"kind", "text"})
    if unknown:
        raise CommandError(f"suggestion takes kind and text, not {', '.join(map(str, unknown))}", 422)
    kind = raw.get("kind") or SUGGESTIONS[0]
    if kind not in SUGGESTIONS:
        raise CommandError(f"A suggestion's kind is one of {', '.join(SUGGESTIONS)}", 422)
    text = raw.get("text") or ""
    if not isinstance(text, str):
        raise CommandError("A suggestion's text must be text", 422)
    if len(text) > MAX_SUGGESTION:
        raise CommandError(f"A suggestion holds at most {MAX_SUGGESTION} characters", 422)
    return submission_file.suggestion_of({"kind": kind, "text": text}) or {}


def _in_session(ctx: Ctx, item: TestSession, ref: str) -> str:
    row = _row(ctx, ref)
    if row.id in (item.scope or []):
        return row.id
    if row.product_id != item.product_id:
        raise CommandError(f"{row.id} belongs to another app than this session", 422)
    if not scores.in_force(row):
        raise CommandError(f"There is nothing to test in {row.id}: it is retired, or kept for reference only", 422)
    scope.widen(item, [row.id], {"kind": "chosen"}, scope.rows_of(ctx.db, item.product_id))
    return row.id


def _take_draft(item: TestSession, row_id: str) -> dict[str, Any]:
    drafts = dict(item.drafts or {})
    found = drafts.pop(row_id, None)
    if found is None:
        return {}
    item.drafts = drafts
    return found


def _keep_drafts(ctx: Ctx, account: Account, item: TestSession) -> int:
    left = {row_id: kept for row_id, kept in (item.drafts or {}).items() if ctx.db.get(Row, row_id) is not None}
    for row_id, kept in left.items():
        ctx.db.add(Result(session_id=item.id, row_id=row_id, product_id=item.product_id, release=item.release, account_id=account.id, observed="skip",
                          note=kept.get("note") or "", suggestion=kept.get("suggestion") or {}, attachments=[], created_at=now(), updated_at=now()))
    item.drafts = {}
    return len(left)


def _rows_done(ctx: Ctx, session_id: int) -> int:
    return int(ctx.db.scalar(select(func.count(Result.id)).where(Result.session_id == session_id, Result.observed != "skip")) or 0)


def _attachments(ctx: Ctx, account: Account, ids: list) -> list[int]:
    clean: list[int] = []
    for value in ids:
        if not isinstance(value, int) or isinstance(value, bool):
            raise CommandError("attachments takes attachment ids returned by POST /api/attachments", 422)
        if value not in clean:
            clean.append(value)
    if len(clean) > 10:
        raise CommandError("Attach at most 10 files to one result", 422)
    if clean:
        owned = set(ctx.db.scalars(select(Attachment.id).where(Attachment.id.in_(clean), Attachment.account_id == account.id)).all())
        foreign = [value for value in clean if value not in owned]
        if foreign:
            raise CommandError(f"Attachment {foreign[0]} is not one of your uploads", 422)
    return clean


def _cap(text: str) -> str:
    raw = text.encode("utf-8")
    return text if len(raw) <= TRANSCRIPT_CAP else raw[:TRANSCRIPT_CAP].decode("utf-8", errors="ignore")


@command("sessions.start", "Start testing an app release",
         {"product": {"type": "string", "required": True, "maxLength": 40, "description": "App id, for example formvis"},
          "release": {"type": "string", "maxLength": 40, "description": "The installed version; defaults to the app's current release"},
          "environment": {"type": "object", "description": "{os, os_version, hardware, notes} describing the machine you test on"},
          "mode": {"type": "string", "enum": list(MODES), "description": "manual for a person, agent for a coding agent run"},
          "agent": {"type": "object", "description": "{client, model} of the agent doing the run"},
          "rows": {"type": "array", "items": {"type": "string"}, "description": "Only these capability row ids"},
          "grades": {"type": "array", "items": {"type": "string", "enum": list(scope.GRADES)},
                     "description": "Only capabilities whose official grade is one of these: full, partial, none (none is Missing)"},
          "categories": {"type": "array", "items": {"type": "string"}, "description": "Only capabilities in these categories, by id, name or index"},
          "into": {"type": "integer", "description": "One of your open sessions for this app and release: add this scope to it instead of opening another"}},
         role="tester", scope="test", tool="start_test_session", rate="120/hour",
         when="Use before you test an app release to open a session listing the capabilities to check: every parity and Beyond capability in force, or only some by grade, "
              "category or id. The same scope again resumes the session you have open; another scope opens a session of its own beside it.")
def sessions_start(ctx: Ctx, product: str, release: str | None = None, environment: dict | None = None, mode: str | None = None,
                   agent: dict | None = None, rows: list | None = None, grades: list | None = None, categories: list | None = None,
                   into: int | None = None) -> dict:
    account = ctx.require("tester")
    item = _product(ctx, product)
    comparison = scores.comparison_of(ctx.db, item.id)
    if comparison is None:
        raise CommandError(f"{item.name} has no comparison yet, so there is nothing to test", 422)
    version = _release(release) or _release(item.release_version) or _release(comparison.tested_version)
    if version is None:
        raise CommandError(f"Name the {item.name} release you have installed", 422)
    chosen = mode or ("agent" if ctx.via == "mcp" else "manual")
    every = scope.rows_of(ctx.db, item.id)
    ids, info = scope.resolve(item, comparison, every, rows, grades, categories)
    if not ids:
        raise CommandError(f"No {item.name} capabilities match that scope", 422)
    if into is not None:
        _, held = _own_open(ctx, into)
        if held.product_id != item.id or held.release != version:
            raise CommandError(f"Session {into} is for another app or release", 422)
        scope.widen(held, ids, info, every)
        return {**dto.session_detail(ctx.db, held), "resumed": True}
    opened = ctx.db.scalars(select(TestSession).where(
        TestSession.account_id == account.id, TestSession.product_id == item.id, TestSession.release == version, TestSession.mode == chosen,
        TestSession.status == "open").order_by(TestSession.id.desc())).all()
    existing = next((held for held in opened if scope.same(held, ids, info, every)), None)
    if existing is not None:
        scope.renew(ctx.db, existing, every, comparison)
        return {**dto.session_detail(ctx.db, existing), "resumed": True}
    session = TestSession(account_id=account.id, product_id=item.id, release=version, environment=_environment(environment), mode=chosen,
                          agent=_agent(ctx, agent) if chosen == "agent" else {}, status="open", rows_done=0)
    scope.put(session, ids, info, every)
    ctx.db.add(session)
    ctx.db.flush()
    ctx.emit("session", id=session.id, product=item.id, action="started", rows_done=0)
    return {**dto.session_detail(ctx.db, session), "resumed": False}


@command("sessions.get", "Show a test session", {"session": {"type": "integer", "required": True, "description": "Session id"}},
         mutates=False, tool="get_test_session",
         when="Use to see a test session's capabilities, what has been recorded so far and which capabilities are still untested.")
def sessions_get(ctx: Ctx, session: int) -> dict:
    return dto.session_detail(ctx.db, _session(ctx, session))


@command("sessions.list", "List test sessions",
         {"product": {"type": "string", "maxLength": 40, "description": "Only sessions for this app"},
          "account": {"type": "string", "maxLength": 40, "description": "Only sessions by this handle"},
          "mine": {"type": "boolean", "description": "Only your own sessions"},
          "status": {"type": "string", "enum": list(STATUSES)},
          "cursor": {"type": "integer", "description": "The next value from the previous page"},
          "limit": {"type": "integer", "description": "Page size, 1 to 100"}},
         mutates=False, tool="list_test_sessions",
         when="Use to find your open sessions to resume (mine true) or to see who tested an app or release recently.")
def sessions_list(ctx: Ctx, product: str | None = None, account: str | None = None, mine: bool | None = None, status: str | None = None,
                  cursor: int | None = None, limit: int | None = None) -> dict:
    query = select(TestSession)
    if mine:
        if ctx.account is None:
            return {"items": [], "next": None, "total": 0}
        query = query.where(TestSession.account_id == ctx.account.id)
    if account:
        handle = _plain(account, "@").lower()
        who = ctx.db.scalars(select(Account).where(func.lower(Account.handle) == handle)).one_or_none()
        if who is None:
            raise CommandError(f"There is no account called {handle}", 404)
        query = query.where(TestSession.account_id == who.id)
    if product:
        query = query.where(TestSession.product_id == _plain(product, "product:"))
    if status:
        query = query.where(TestSession.status == status)
    total = int(ctx.db.scalar(select(func.count()).select_from(query.subquery())) or 0)
    size = clamp(limit, 1, 100, 20)
    if cursor:
        query = query.where(TestSession.id < cursor)
    items = list(ctx.db.scalars(query.order_by(TestSession.id.desc()).limit(size + 1)).all())
    more = len(items) > size
    items = items[:size]
    return {"items": dto.sessions(ctx.db, items), "next": items[-1].id if more and items else None, "total": total}


@command("sessions.record", "Record what you observed for one capability",
         {"session": {"type": "integer", "required": True, "description": "Session id from start_test_session"},
          "row": {"type": "string", "required": True, "maxLength": 60, "description": "Capability row id from the session, for example formvis.r001"},
          "observed": {"type": "string", "required": True, "enum": list(OBSERVED),
                       "description": "works, partial, broken, missing, or skip when you could not test it"},
          "note": {"type": "string", "maxLength": 4000, "description": "Concrete evidence: what you did and what happened"},
          "suggestion": SUGGESTION,
          "attachments": {"type": "array", "items": {"type": "integer"}, "description": "Ids of files you uploaded with POST /api/attachments"},
          "guided": {"type": "boolean", "description": "true when the person followed the guide in the app's window; set by the FormBench window"},
          "command_seen": {"type": "boolean", "description": "true when FormBench saw the app run the capability's command; set by the FormBench window"}},
         role="tester", scope="test", tool="record_result", rate="1200/hour",
         when="Use after you exercised one capability in the app and observed whether it works, partly works, is broken or is missing; put the concrete evidence in note, "
              "and what should be better, or a grade or check that looks wrong, in suggestion.")
def sessions_record(ctx: Ctx, session: int, row: str, observed: str, note: str | None = None, suggestion: dict | None = None, attachments: list | None = None,
                    guided: bool | None = None, command_seen: bool | None = None) -> dict:
    account, item = _own_open(ctx, session)
    if (guided or command_seen) and (ctx.scopes is not None or ctx.via != "window"):
        raise CommandError("Only the FormBench window says that a capability was guided or that its command was seen", 403)
    said = _suggestion(suggestion) if suggestion is not None else None
    row_id = _in_session(ctx, item, row)
    files = _attachments(ctx, account, attachments) if attachments is not None else None
    kept = _take_draft(item, row_id)
    note = kept.get("note") if note is None else note
    said = kept.get("suggestion") if said is None else said
    result = ctx.db.scalars(select(Result).where(Result.session_id == item.id, Result.row_id == row_id)).one_or_none()
    if result is None:
        result = Result(session_id=item.id, row_id=row_id, product_id=item.product_id, release=item.release, account_id=account.id,
                        observed=observed, note=(note or "").strip(), suggestion=said or {}, attachments=files or [], guided=bool(guided),
                        command_seen=bool(command_seen), created_at=now(), updated_at=now())
        ctx.db.add(result)
    else:
        result.observed = observed
        if note is not None:
            result.note = note.strip()
        if said is not None:
            result.suggestion = said
        if files is not None:
            result.attachments = files
        if guided is not None:
            result.guided = guided
        if command_seen is not None:
            result.command_seen = command_seen
        result.updated_at = now()
    ctx.db.flush()
    item.rows_done = _rows_done(ctx, item.id)
    hooks.fire("result.recorded", ctx, result=result)
    verification = verify.refresh(ctx, row_id, item.release)
    ctx.emit("session", id=item.id, product=item.product_id, action="recorded", rows_done=item.rows_done)
    accounts = accounts_by_ids(ctx.db, {account.id})
    return {"result": dto.result_dto(result, accounts), "verification": dto.verification_dto(verification), "session": dto.session_dto(item, accounts)}


@command("sessions.jot", "Keep a note or a suggestion on a check, marked or not",
         {"session": {"type": "integer", "required": True, "description": "Session id"},
          "row": {"type": "string", "required": True, "maxLength": 60, "description": "Capability row id, for example formvis.r001"},
          "note": {"type": "string", "maxLength": 4000, "description": "The note; an empty one takes it back"},
          "suggestion": SUGGESTION},
         role="tester", scope="test", tool="jot_on_check", rate="6000/hour",
         when="Use to keep a note or a suggestion on a check before you have an outcome for it, or to change one without touching the outcome. A check that has neither outcome when the "
              "session is finished is kept as skipped with its note and suggestion.")
def sessions_jot(ctx: Ctx, session: int, row: str, note: str | None = None, suggestion: dict | None = None) -> dict:
    account, item = _own_open(ctx, session)
    said = _suggestion(suggestion) if suggestion is not None else None
    row_id = _in_session(ctx, item, row)
    result = ctx.db.scalars(select(Result).where(Result.session_id == item.id, Result.row_id == row_id)).one_or_none()
    if result is not None:
        if note is not None and note.strip() != result.note:
            result.note = note.strip()
        if said is not None and said != (result.suggestion or {}):
            result.suggestion = said
        ctx.db.flush()
        return {"row": row_id, "note": result.note, "suggestion": result.suggestion or None, "observed": result.observed}
    kept = dict((item.drafts or {}).get(row_id) or {})
    kept.update({**({"note": note.strip()} if note is not None else {}), **({"suggestion": said} if said is not None else {})})
    drafts = {key: value for key, value in (item.drafts or {}).items() if key != row_id}
    kept = {key: value for key, value in kept.items() if value}
    item.drafts = {**drafts, row_id: kept} if kept else drafts
    return {"row": row_id, "note": kept.get("note", ""), "suggestion": kept.get("suggestion"), "observed": None}


@command("sessions.finish", "Finish a test session",
         {"session": {"type": "integer", "required": True, "description": "Session id"},
          "transcript": {"type": "string", "description": "Agents: the full log of the run (kept up to 200 KB); agent results count only with it"},
          "summary": {"type": "string", "maxLength": 2000, "description": "A few sentences on how the run went"}},
         role="tester", scope="test", tool="finish_test_session",
         when="Use when you have recorded every capability you could test; agents must attach the transcript of the run so their results can count.")
def sessions_finish(ctx: Ctx, session: int, transcript: str | None = None, summary: str | None = None) -> dict:
    account, item = _own_open(ctx, session)
    text = _cap(transcript or "")
    item.transcript = text
    item.transcript_sha256 = hashlib.sha256(text.encode("utf-8")).hexdigest() if text.strip() else None
    item.summary = (summary or "").strip()
    item.status = "finished"
    item.finished_at = now()
    kept = _keep_drafts(ctx, account, item)
    ctx.db.flush()
    results = list(ctx.db.scalars(select(Result).where(Result.session_id == item.id)).all())
    rows = {row.id: row for row in ctx.db.scalars(select(Row).where(Row.id.in_([r.row_id for r in results])))} if results else {}
    results.sort(key=lambda r: (rows[r.row_id].position if r.row_id in rows else 0, r.row_id))
    key = scores.form_key(scores.comparison_of(ctx.db, item.product_id))
    agreed: list[str] = []
    verified: list[str] = []
    mismatches: list[dict[str, Any]] = []
    suggestions: list[dict[str, Any]] = []
    for result in results:
        found = verify.refresh(ctx, result.row_id, item.release)
        if found is not None and result.id in (found.supporting or []):
            if found.via == verify.REVIEW:
                verified.append(result.row_id)
            if len(found.supporting) > 1:
                agreed.append(result.row_id)
        row = rows.get(result.row_id)
        if row is None:
            continue
        official = scores.grade_of(row, key)
        if result.suggestion:
            suggestions.append({"row": row.id, "feature": row.feature, "observed": result.observed, "official": official, "starred": scores.starred(row, key),
                                "note": result.note, **result.suggestion})
        if result.observed not in scores.GRADE_FOR:
            continue
        if official in GRADES and scores.GRADE_FOR[result.observed] != official:
            mismatches.append({"row": row.id, "feature": row.feature, "observed": result.observed, "official": official,
                               "starred": scores.starred(row, key)})
    item.rows_done = _rows_done(ctx, item.id)
    activity.record(relay(ctx), "session.finished", target=f"session:{item.id}", product=item.product_id,
                    data={"rows": item.rows_done, "agreed": len(agreed), "release": item.release, "mode": item.mode})
    hooks.fire("session.finished", ctx, session=item)
    ctx.emit("session", id=item.id, product=item.product_id, action="finished", rows_done=item.rows_done)
    return {"session": dto.session_dto(item, accounts_by_ids(ctx.db, {account.id})), "agreed_rows": agreed, "verified_rows": verified,
            "mismatches": mismatches, "suggestions": suggestions, "kept_as_skip": kept}


@command("sessions.abandon", "Abandon a test session", {"session": {"type": "integer", "required": True, "description": "Session id"}},
         role="tester", scope="test", tool="abandon_test_session",
         when="Use when a session was started by mistake or cannot be completed, so it stops showing as open; recorded manual results still count.")
def sessions_abandon(ctx: Ctx, session: int) -> dict:
    account, item = _own_open(ctx, session)
    item.status = "abandoned"
    item.finished_at = now()
    ctx.emit("session", id=item.id, product=item.product_id, action="abandoned", rows_done=item.rows_done)
    return dto.session_dto(item, accounts_by_ids(ctx.db, {account.id}))


@command("results.for_row", "Show test results for a capability",
         {"row": {"type": "string", "required": True, "maxLength": 60, "description": "Capability row id"},
          "release": {"type": "string", "maxLength": 40, "description": "Defaults to the app's current release"}},
         mutates=False, tool="get_row_results",
         when="Use to see what testers observed for one capability on a release, how many saw the same, and whether a reviewer verified it.")
def results_for_row(ctx: Ctx, row: str, release: str | None = None) -> dict:
    target = _row(ctx, row)
    owner = ctx.db.get(Product, target.product_id)
    version = _release(release) or _release(owner.release_version if owner is not None else None)
    query = select(Result).where(Result.row_id == target.id, Result.observed != "skip")
    if version:
        query = query.where(Result.release == version)
    items = list(ctx.db.scalars(query.order_by(Result.updated_at.desc(), Result.id.desc())).all())
    latest: dict[int, Result] = {}
    for item in items:
        latest.setdefault(item.account_id, item)
    tally: dict[str, int] = {}
    for item in latest.values():
        tally[item.observed] = tally.get(item.observed, 0) + 1
    shown = items[:50]
    accounts = accounts_by_ids(ctx.db, {item.account_id for item in shown})
    found = verify.current(ctx.db, target.id, version) if version else None
    return {"release": version, "results": [dto.result_dto(item, accounts) for item in shown], "verification": dto.verification_dto(found), "tally": tally}


@command("verification.status", "Show where testers agree about an app and what a reviewer verified",
         {"product": {"type": "string", "required": True, "maxLength": 40, "description": "App id"},
          "release": {"type": "string", "maxLength": 40, "description": "Defaults to the app's current release"}},
         mutates=False, tool="get_verification_status",
         when="Use to read which capabilities of an app testers saw the same way on a release, which of them nodemode-ai or gbarnai verified, and the resulting community parity score. Agreement alone is not verification.")
def verification_status(ctx: Ctx, product: str, release: str | None = None) -> dict:
    item = _product(ctx, product)
    version = _release(release) or _release(item.release_version)
    rows = list(ctx.db.scalars(select(Row).where(Row.product_id == item.id)).all())
    found = scores.verifications_for(ctx.db, item.id, version)
    return {"product": item.id, "release": version, "rows": {rid: dto.verification_dto(v) for rid, v in sorted(found.items())},
            "community": scores.community(rows, found)}


@command("verification.set", "Settle what testers saw for a capability",
         {"row": {"type": "string", "required": True, "maxLength": 60, "description": "Capability row id"},
          "observed": {"type": "string", "required": True, "enum": OUTCOMES + ["clear"],
                       "description": "The outcome to settle on, or clear to go back to what testers recorded"},
          "release": {"type": "string", "maxLength": 40, "description": "Defaults to the app's current release"}},
         role="maintainer", scope="maintain", tool="set_row_verification",
         when="Use only as a maintainer to settle which outcome the community score counts for a capability on a release, or pass clear to undo that. It gives no Verified badge; only a review on formai.tools does.")
def verification_set(ctx: Ctx, row: str, observed: str, release: str | None = None) -> dict | None:
    ctx.require("maintainer")
    target = _row(ctx, row)
    owner = ctx.db.get(Product, target.product_id)
    version = _release(release) or _release(owner.release_version if owner is not None else None)
    if version is None:
        raise CommandError("This app has no current release; pass the release", 422)
    return dto.verification_dto(verify.override(ctx, target, version, observed))


@command("rankings.get", "Rank the Form apps", {"by": {"type": "string", "enum": list(scores.SORTS), "description": "Sort order, official by default"}},
         mutates=False, tool="get_rankings",
         when="Use to compare every Form app by official parity, by Beyond (what the replaced product does not have), parity on the capabilities testers agree about, satisfaction, momentum or open bugs.")
def rankings_get(ctx: Ctx, by: str | None = None) -> dict:
    order = by or "official"
    return {"by": order, "items": scores.rankings(ctx.db, order)}


@command("leaderboards.rows", "List capability leaderboards",
         {"kind": {"type": "string", "required": True, "enum": ["gaps", "broken"],
                   "description": "gaps: missing or partial capabilities people want most; broken: capabilities most seen broken on current releases"},
          "product": {"type": "string", "maxLength": 40, "description": "Only this app"},
          "limit": {"type": "integer", "description": "1 to 50, 10 by default"}},
         mutates=False, tool="get_row_leaderboard",
         when="Use to find the most wanted missing capabilities or the capabilities most often seen broken on current releases.")
def leaderboards_rows(ctx: Ctx, kind: str, product: str | None = None, limit: int | None = None) -> list:
    size = clamp(limit, 1, 50, 10)
    pid = _plain(product, "product:") or None
    return scores.gap_rows(ctx.db, pid, size) if kind == "gaps" else scores.broken_rows(ctx.db, pid, size)
