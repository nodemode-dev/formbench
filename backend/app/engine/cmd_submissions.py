import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.auth import local
from app.core import config
from app.core.db import iso, now
from app.engine import settings
from app.engine.cmd_release import require_owner
from app.engine.commands import CommandError, Ctx, command
from app.models.account import Account
from app.models.parity import Product, Row
from app.models.submission import ReviewSeen, SentSubmission
from app.models.testing import RowVerification
from app.submissions import draft, github_link, signing, site, submission_file
from app.testing import scores, verify

REVIEWERS = ("nodemode-ai", "gbarnai")
STATUSES = ("pending", "verified", "rejected")
DECISIONS = ("verified", "rejected", "pending")
MAX_REASON = 500
SETTLED = timedelta(minutes=5)
MAX_PAGES = 50
NOT_YET = "{site} does not take benchmarks yet, so nothing was sent. " + site.FILE_WAY
NO_QUEUE = "{site} has no review queue yet."
NO_LINK = "{site} cannot link GitHub yet."
UNKNOWN_WINDOW = ("This window cannot {what}, because it was not opened from the link FormBench printed in the terminal that started it. "
                  "Open that link, or use the FormBench app.")
NOT_ASKED = "Nobody was asked whether to {what}. Run it with ./formbench cli, which asks in the FormBench window."
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

SESSION = {"type": "integer", "required": True, "description": "A finished test session's id"}
NAME = {"type": "string", "required": True, "maxLength": 200, "description": "The name the page shows once the benchmark is verified, up to 40 characters; until then it says A tester"}
GITHUB = {"type": "string", "maxLength": 80, "description": "The person's GitHub login, if they want it shown once the benchmark is verified"}
LEAVE_OUT = {"type": "object", "description": "{rows, notes, suggestions, pictures}: row ids whose result, note, suggestion or picture stays on this computer"}
COPIES = {"type": "object", "description": "{row id: attachment id}: a smaller copy of that row's picture, made by the FormBench window"}


def owner_act(ctx: Ctx, what: str) -> None:
    require_owner(ctx, what)
    if ctx.via not in ("window", "cli"):
        raise CommandError(f"Only the FormBench window or the command line can {what}", 403)


def owner_said_yes(ctx: Ctx, what: str) -> None:
    owner_act(ctx, what)
    if not ctx.confirmed:
        raise CommandError((UNKNOWN_WINDOW if ctx.via == "window" else NOT_ASKED).format(what=what), 403)


def owner(ctx: Ctx) -> Account:
    if ctx.account is not None:
        return ctx.account
    found = ctx.db.scalars(select(Account).where(Account.handle == config.OWNER_HANDLE)).one_or_none()
    if found is None:
        raise CommandError("Open FormBench once first, so this computer has an owner", 409)
    return found


def valid_key(value: str) -> str:
    text = value.strip()
    if not text:
        return ""
    path = Path(text).expanduser()
    if not path.is_file():
        raise CommandError(f"There is no file at {path}", 409)
    try:
        signing.fingerprint(str(path.resolve()))
    except signing.SignError as err:
        raise CommandError(str(err), 409) from None
    return str(path.resolve())


def valid_login(value: str) -> str:
    text = value.strip().lstrip("@").lower()
    if text and text not in REVIEWERS:
        raise CommandError(f"Reviewers are {' and '.join(REVIEWERS)}", 422)
    return text


def sent_dto(item: SentSubmission | None) -> dict | None:
    return None if item is None else {"id": item.submission_id, "status": item.status, "url": item.url, "sent_at": iso(item.sent_at),
                                      "checked_at": iso(item.checked_at)}


@command("submissions.preview", "Show what submitting a test session would send",
         {"session": SESSION, "leave_out": LEAVE_OUT, "copies": COPIES}, mutates=False, role="tester", scope="read", tool="preview_submission",
         when="Use to see exactly what a finished test session would send to formai.tools; it sends nothing, and only the person can send it, from the FormBench window.")
def submissions_preview(ctx: Ctx, session: int, leave_out: dict | None = None, copies: dict | None = None) -> dict:
    found = draft.gather(ctx.db, owner(ctx), session, leave_out, copies)
    problem = draft.problem_of(found)
    doc: dict[str, Any] | None = None
    size = 0
    if problem is None:
        try:
            made = found.document("Name", None)
            size = len(submission_file.dump(made))
            doc = {**made, "shots": [{**{k: v for k, v in shot.items() if k != "data"}, "bytes": len(shot["data"]) * 3 // 4} for shot in made["shots"]]}
            doc["tester"] = {"name": "", "github": None}
        except submission_file.Refused as err:
            problem = {"code": err.code, "message": str(err)}
    item = found.session
    return {
        "session": item.id, "id": found.sid, "product": found.product.id, "name": found.product.name, "version": item.release,
        "parity_release": found.parity_release, "formbench_version": draft.VERSION, "system": found.system, "started_at": iso(item.started_at),
        "finished_at": iso(item.finished_at), "mode": item.mode, "agent": item.agent or {}, "rows": found.rows, "ready": problem is None, "problem": problem,
        "bytes": size, "document": doc, "scope": found.scope, "site": site.host(), "page": site.page(found.product.id), "drop_page": site.page(),
        "sent": sent_dto(ctx.db.get(SentSubmission, item.id)),
        "limits": {"name": submission_file.MAX_NAME, "note": submission_file.MAX_NOTE, "pictures": submission_file.MAX_SHOTS,
                   "picture_bytes": submission_file.MAX_SHOT_BYTES, "bytes": submission_file.MAX_BYTES},
    }


def save_folder() -> Path:
    downloads = Path.home() / "Downloads"
    return downloads if downloads.is_dir() else config.DATA_DIR / "exports"


@command("submissions.export", "Save a test session as a benchmark file",
         {"session": SESSION, "name": NAME, "github": GITHUB, "leave_out": LEAVE_OUT, "copies": COPIES}, role="admin", scope="admin", own=True,
         tool="export_submission", rate="60/hour",
         when="Only the person does this, from the FormBench window or command line: it writes the file they can drop on formai.tools/benchmarks/.")
def submissions_export(ctx: Ctx, session: int, name: str, github: str | None = None, leave_out: dict | None = None, copies: dict | None = None) -> dict:
    owner_act(ctx, "save a benchmark file")
    doc = draft.finished_document(draft.gather(ctx.db, owner(ctx), session, leave_out, copies), name, github)
    raw = submission_file.dump(doc)
    file = submission_file.file_name(doc)
    last: OSError | None = None
    for folder in dict.fromkeys((save_folder(), config.DATA_DIR / "exports")):
        try:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / file).write_bytes(raw)
            return {"file": file, "path": str(folder / file), "folder": str(folder), "bytes": len(raw), "id": doc["id"],
                    "sha256": submission_file.digest(doc), "drop_page": site.page()}
        except OSError as err:
            last = err
    raise CommandError(f"The file could not be saved: {last.strerror if last else 'no folder can be written'}", 500)


@command("submissions.send", "Submit a test session to formai.tools",
         {"session": SESSION, "name": NAME, "github": GITHUB, "leave_out": LEAVE_OUT, "copies": COPIES,
          "confirm": {"type": "boolean", "required": True, "description": "true: the person has seen what goes and pressed Submit"}},
         role="admin", scope="admin", own=True, tool="send_submission", rate="30/hour",
         when="Only the person does this, from the FormBench window or command line, after looking at every row, note and picture that goes.")
def submissions_send(ctx: Ctx, session: int, name: str, confirm: bool, github: str | None = None, leave_out: dict | None = None,
                     copies: dict | None = None) -> dict:
    owner_said_yes(ctx, "submit a benchmark")
    if not confirm:
        raise CommandError("Nothing was sent. Look at what goes, then pass confirm: true", 422)
    found = draft.gather(ctx.db, owner(ctx), session, leave_out, copies)
    before = ctx.db.get(SentSubmission, session)
    if before is not None:
        return {**(sent_dto(before) or {}), "already": True}
    doc = draft.finished_document(found, name, github)
    product, sid = doc["product"], doc["id"]
    proof = github_link.proof_for(ctx.db, owner(ctx), doc["tester"]["github"])
    ctx.db.commit()
    status, body, retry = site.call("POST", "/submissions", submission_file.dump(doc), more={github_link.HEADER: proof} if proof else None)
    if status == 409:
        answer: dict[str, Any] = {}
    else:
        answer = site.body_of(status, body, retry, NOT_YET.format(site=site.host()))
    said = answer.get("status")
    item = SentSubmission(session_id=session, submission_id=sid, product_id=product, sha256=submission_file.digest(doc),
                          status=said if said in STATUSES else "pending", url=site.own_url(answer.get("url"), product), sent_at=now(), checked_at=now())
    ctx.db.add(item)
    ctx.db.flush()
    ctx.emit("session", id=session, product=product, action="submitted", rows_done=found.session.rows_done)
    return {**(sent_dto(item) or {}), "already": status in (200, 409)}


def linking(ctx: Ctx) -> None:
    require_owner(ctx, "link GitHub")
    if ctx.via != "window":
        raise CommandError("GitHub is linked in the FormBench window, in Your settings", 403)
    owner_said_yes(ctx, "link GitHub")


@command("github.start", "Ask for a code to link GitHub", role="admin", scope="admin", own=True, rate="20/hour",
         when="Only the person does this, in the FormBench window.")
def github_start(ctx: Ctx) -> dict:
    linking(ctx)
    ctx.db.commit()
    status, body, retry = site.call("POST", "/github/start", b"{}")
    return github_link.code_of(site.body_of(status, body, retry, NO_LINK.format(site=site.host())), site.host())


@command("github.finish", "See whether the code was entered on GitHub, and keep the link",
         {"device_code": {"type": "string", "required": True, "maxLength": 128, "description": "The device code github.start answered with"}},
         role="admin", scope="admin", own=True, rate="400/hour", when="Only the person does this, in the FormBench window.")
def github_finish(ctx: Ctx, device_code: str) -> dict:
    linking(ctx)
    if not github_link.DEVICE_CODE.fullmatch(device_code):
        raise CommandError("That is not a device code", 422)
    ctx.db.commit()
    status, body, retry = site.call("POST", "/github/finish", submission_file.dump({"device_code": device_code}))
    found = github_link.answer_of(site.body_of(status, body, retry, NO_LINK.format(site=site.host())), site.host())
    if found["status"] != "linked":
        return found
    github_link.keep(ctx.db, owner(ctx), found)
    ctx.db.flush()
    return {"status": "linked", "login": found["login"]}


@command("github.unlink", "Forget the linked GitHub account", role="admin", scope="admin", own=True, rate="60/hour",
         when="Only the person does this, in the FormBench window.")
def github_unlink(ctx: Ctx) -> dict:
    linking(ctx)
    github_link.forget(ctx.db, owner(ctx))
    ctx.db.flush()
    return {"status": "none"}


def public_items(product: str | None) -> tuple[list[dict[str, Any]], bool]:
    found: dict[str, dict[str, Any]] = {}
    params = {"product": product} if product else {}
    for _ in range(MAX_PAGES):
        status, body, retry = site.call("GET", "/submissions", params=params or None)
        answer = site.body_of(status, body, retry, f"{site.host()} has no benchmarks yet.")
        for item in (public_dto(x) for x in site.items_of(answer)):
            if item is not None:
                found.setdefault(item["id"], item)
        after = answer.get("next")
        if not (isinstance(after, str) and UUID.fullmatch(after)) or after == params.get("after"):
            return list(found.values()), not after
        params = {**params, "after": after}
    return list(found.values()), False


def public_suggestion(value: Any) -> dict[str, str] | None:
    found = submission_file.suggestion_of(value)
    return found if found is not None and found["kind"] in submission_file.SUGGESTIONS else None


def public_scope(item: dict[str, Any]) -> dict[str, Any] | None:
    try:
        submission_file.check_scope(item)
    except submission_file.Refused:
        return None
    return item.get("scope")


def public_dto(item: dict[str, Any]) -> dict[str, Any] | None:
    sid, product, status = item.get("id"), item.get("product"), item.get("status")
    if not (isinstance(sid, str) and UUID.fullmatch(sid) and isinstance(product, str) and submission_file.PRODUCT.fullmatch(product)):
        return None
    if status not in ("pending", "verified") or not isinstance(item.get("results"), list):
        return None
    text = submission_file.plain
    rows = [{"row": r["row"], "observed": r["observed"], "note": text(r.get("note"), submission_file.MAX_NOTE, lines=True) if status == "verified" else "",
             "suggestion": public_suggestion(r.get("suggestion")) if status == "verified" else None}
            for r in item["results"] if isinstance(r, dict) and isinstance(r.get("row"), str)
            and submission_file.ROW.fullmatch(r["row"]) and r.get("observed") in submission_file.OBSERVED]
    system = item.get("system") if isinstance(item.get("system"), dict) else {}
    tester = item.get("tester") if isinstance(item.get("tester"), dict) else {}
    review = item.get("review") if status == "verified" and isinstance(item.get("review"), dict) else {}
    return {
        "id": sid, "product": product, "status": status,
        "review": {"by": review["by"], "at": text(review.get("at"), 40)} if review.get("by") in REVIEWERS else None,
        "version":text(item.get("version"), 40), "parity_release": text(item.get("parity_release"), 20),
        "system": {key: text(system.get(key), 40) for key in submission_file.SYSTEM_KEYS}, "tester": {"name": text(tester.get("name"), 40)},
        "mode": "agent" if item.get("mode") == "agent" else "manual", "finished_at": text(item.get("finished_at"), 40),
        "received_at": text(item.get("received_at"), 40), "sha256": text(item.get("sha256"), 64), "scope": public_scope(item), "results": rows,
        "counts": {o: sum(r["observed"] == o for r in rows) for o in submission_file.OBSERVED}, "url": site.own_url(item.get("url"), product),
    }


def adopt(ctx: Ctx, items: list[dict[str, Any]], product: str | None, whole: bool) -> None:
    listed = {item["id"]: item for item in items}
    query = select(SentSubmission)
    if product:
        query = query.where(SentSubmission.product_id == product)
    for sent in ctx.db.scalars(query).all():
        if sent.submission_id in listed:
            sent.status, sent.url, sent.checked_at = listed[sent.submission_id]["status"], listed[sent.submission_id]["url"], now()
        elif whole and now() - sent.sent_at > SETTLED:
            sent.status, sent.checked_at = "gone", now()
    wanted: dict[tuple[str, str], str] = {}
    for item in items:
        for result in item["results"] if item["status"] == "verified" else []:
            if result["observed"] != "skip":
                wanted.setdefault((result["row"], item["version"]), result["observed"])
    marks = select(RowVerification).where(RowVerification.via == verify.REVIEW)
    if product:
        marks = marks.where(RowVerification.product_id == product)
    for mark in ctx.db.scalars(marks).all() if whole else []:
        if (mark.row_id, mark.release) not in wanted:
            verify.unreviewed(ctx, mark)
    for (row_id, version), observed in wanted.items():
        verify.reviewed(ctx, row_id, version, observed)


@command("submissions.list", "List the benchmarks on formai.tools",
         {"product": {"type": "string", "maxLength": 40, "description": "Only this app"}}, mutates=False, role="tester", scope="read",
         tool="list_submissions", rate="60/hour",
         when="Use to see the benchmarks people sent to formai.tools, which await review and which nodemode-ai or gbarnai verified. It asks formai.tools.")
def submissions_list(ctx: Ctx, product: str | None = None) -> dict:
    pid = (product or "").strip().removeprefix("product:") or None
    ctx.db.commit()
    items, whole = public_items(pid)
    adopt(ctx, items, pid, whole)
    return {"items": items, "site": site.host(), "page": site.page(pid or "")}


def reviewer(ctx: Ctx) -> tuple[str, str]:
    owner_said_yes(ctx, "review benchmarks")
    key = str(settings.get(ctx.db, "review_key") or "").strip()
    login = str(settings.get(ctx.db, "review_login") or "").strip()
    if not key or not login:
        raise CommandError("Choose who reviews and the SSH key that signs for them first", 409)
    return key, login


def signed_call(path: str, key: str, text: str) -> tuple[int, Any, str | None]:
    try:
        body = signing.signed(key, text)
    except signing.SignError as err:
        raise CommandError(str(err), 409) from None
    return site.call("POST", path, submission_file.dump(body))


def at() -> str:
    return datetime.now(UTC).isoformat(timespec="microseconds")


def graded(ctx: Ctx, product: str, results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    comparison = scores.comparison_of(ctx.db, product)
    key = scores.form_key(comparison)
    ids = [r["row"] for r in results]
    rows = {r.id: r for r in ctx.db.scalars(select(Row).where(Row.id.in_(ids), Row.product_id == product)).all()}
    out = []
    for item in results:
        row = rows.get(item["row"])
        official = scores.grade_of(row, key) if row is not None else ""
        implied = scores.GRADE_FOR.get(item["observed"], "")
        out.append({**item, "feature": row.feature if row is not None else "", "official": official, "implied": implied, "lane": key,
                    "gap": (row.gap or None) if row is not None else None, "starred": row is not None and scores.starred(row, key),
                    "differs": bool(implied and official in ("full", "partial", "none") and implied != official)})
    return out


def tested_version(ctx: Ctx, product: str) -> str:
    comparison = scores.comparison_of(ctx.db, product)
    tested = ((comparison.release or {}).get("tested") or {}).get(product) if comparison is not None else None
    return str((tested or {}).get("version") or "")


def queue_dto(ctx: Ctx, item: dict[str, Any]) -> dict[str, Any] | None:
    doc = item.get("submission")
    sid = item.get("id")
    if not (isinstance(sid, str) and UUID.fullmatch(sid)):
        return None
    problem = ""
    sha = ""
    try:
        submission_file.check(doc)
        sha = submission_file.digest(doc)
        if doc["id"] != sid or (item.get("sha256") and item["sha256"] != sha):
            problem = "What the site sent does not match its own SHA-256, so it cannot be reviewed."
    except submission_file.Refused as err:
        problem = f"This file does not pass FormBench's own check: {err}"
    product = doc["product"] if not problem else ""
    seen = ctx.db.get(ReviewSeen, sid) or ReviewSeen(submission_id=sid)
    seen.product_id, seen.sha256, seen.problem, seen.seen_at = product, sha, problem, now()
    ctx.db.add(seen)
    head = {"id": sid, "sha256": sha, "received_at": submission_file.plain(item.get("received_at"), 40), "problem": problem}
    if problem:
        return {**head, "submission": None}
    found = ctx.db.get(Product, product)
    pictures = {shot["name"]: f"data:{shot['type']};base64,{shot['data']}" for shot in doc["shots"]}
    results = [{**r, "picture": pictures.get(r["shot"] or "")} for r in graded(ctx, product, doc["results"])]
    head["github_checked"] = github_link.said_by_site(item.get("github"), doc["tester"]["github"])
    return {**head, "name": found.name if found is not None else product, "graded_version": tested_version(ctx, product), "page": site.page(product),
            "submission": {key: value for key, value in doc.items() if key not in ("shots", "results")}, "results": results}


def who_reviews(ctx: Ctx) -> dict:
    login, key = (str(settings.get(ctx.db, name) or "") for name in ("review_login", "review_key"))
    return {"login": login, "key": key, "reviewers": list(REVIEWERS), "proved": local.proved(ctx.db), "site": site.host()}


@command("reviews.who", "Show who reviews benchmarks on this computer", mutates=False, role="admin", scope="admin", own=True, tool="get_reviewer",
         when="Only the person reads this, from the FormBench window or command line.")
def reviews_who(ctx: Ctx) -> dict:
    owner_act(ctx, "see who reviews on this computer")
    return who_reviews(ctx)


@command("reviews.setup", "Choose who reviews benchmarks on this computer",
         {"login": {"type": "string", "required": True, "maxLength": 40, "description": "nodemode-ai or gbarnai; empty for nobody"},
          "key": {"type": "string", "required": True, "maxLength": 1000, "description": "The SSH key file that signs for them; only its path is kept"}},
         role="admin", scope="admin", own=True, tool="set_reviewer", rate="30/hour",
         when="Only for nodemode-ai and gbarnai, from their own FormBench window or command line; formai.tools checks the key before FormBench shows Moderation and Admin.")
def reviews_setup(ctx: Ctx, login: str, key: str) -> dict:
    owner_said_yes(ctx, "choose who reviews")
    name, path, kept = valid_login(login), valid_key(key), ""
    if name and path:
        ctx.db.commit()
        status, body, retry = signed_call("/review/queue", path, signing.queue_payload(name, at(), ""))
        site.body_of(status, body, retry, NO_QUEUE.format(site=site.host()))
        kept = local.proof(name, path)
    elif name or path:
        raise CommandError("Choose both the name and the key, or neither", 422)
    for setting, value in (("review_login", name), ("review_key", path), ("review_proof", kept)):
        settings.put(ctx.db, setting, value, ctx.account_id)
    ctx.db.flush()
    account = local.settle(ctx.db)
    ctx.db.flush()
    ctx.emit("settings.changed", key="review_login")
    ctx.emit("reputation", audience=account.id, reputation=account.reputation, role=account.role)
    return {**who_reviews(ctx), "role": account.role}


@command("reviews.queue", "Show the benchmarks waiting for review",
         {"after": {"type": "string", "maxLength": 36, "description": "The next value of the previous part, when more wait than one answer holds"}}, mutates=False, role="admin", scope="admin", tool="review_queue", rate="120/hour",
         when="Only for nodemode-ai and gbarnai, from their own FormBench window or command line; it signs a request to formai.tools with their SSH key.")
def reviews_queue(ctx: Ctx, after: str | None = None) -> dict:
    key, login = reviewer(ctx)
    if after and not UUID.fullmatch(after):
        raise CommandError("after takes the next value of the previous part", 422)
    ctx.db.commit()
    status, body, retry = signed_call("/review/queue", key, signing.queue_payload(login, at(), after or ""))
    answer = site.body_of(status, body, retry, NO_QUEUE.format(site=site.host()))
    items = [item for item in (queue_dto(ctx, x) for x in site.items_of(answer)) if item is not None]
    total, more = answer.get("waiting"), answer.get("next")
    head = {"reviewer": login, "site": site.host(), "items": items, "waiting": total if isinstance(total, int) else len(items),
            "next": more if isinstance(more, str) and UUID.fullmatch(more) else None}
    if after:
        return {**head, "verified": [], "note": ""}
    decided: list[dict[str, Any]] = []
    note = ""
    try:
        public, whole = public_items(None)
        adopt(ctx, public, None, whole)
        names = {p.id: p.name for p in ctx.db.scalars(select(Product)).all()}
        decided = [{**item, "name": names.get(item["product"], item["product"]), "graded_version": tested_version(ctx, item["product"]),
                    "results": graded(ctx, item["product"], item["results"])} for item in public if item["status"] == "verified"]
    except CommandError as err:
        note = f"The verified ones could not be listed. {err}"
    return {**head, "verified": decided, "note": note}


def digest_of(ctx: Ctx, submission: str, decision: str) -> str:
    seen = ctx.db.get(ReviewSeen, submission)
    if seen is not None and seen.problem and decision == "verified":
        raise CommandError(seen.problem, 409)
    if seen is not None and seen.sha256:
        return seen.sha256
    if decision == "pending":
        status, body, retry = site.call("GET", f"/submissions/{submission}")
        found = site.body_of(status, body, retry, "That benchmark is not on the page any more").get("sha256")
        if isinstance(found, str) and submission_file.SHA256.fullmatch(found):
            return found
    raise CommandError("Open the review queue first, so what you sign is what you looked at", 409)


@command("reviews.decide", "Verify or reject a benchmark, or take a verification back",
         {"submission": {"type": "string", "required": True, "maxLength": 36, "description": "The benchmark's id"},
          "decision": {"type": "string", "required": True, "enum": list(DECISIONS), "description": "verified, rejected, or pending to take a verification back"},
          "reason": {"type": "string", "maxLength": MAX_REASON, "description": "Why; needed for a rejection"}},
         role="admin", scope="admin", tool="decide_review", rate="120/hour",
         when="Only for nodemode-ai and gbarnai, from their own FormBench window or command line, after they looked at the benchmark; it signs the decision with their SSH key.")
def reviews_decide(ctx: Ctx, submission: str, decision: str, reason: str | None = None) -> dict:
    key, login = reviewer(ctx)
    sid = submission.strip().lower()
    if not UUID.fullmatch(sid):
        raise CommandError("That is not a benchmark's id", 422)
    why = submission_file.plain(reason, MAX_REASON)
    if decision == "rejected" and not why:
        raise CommandError("Say why it is rejected", 422)
    sha = digest_of(ctx, sid, decision)
    ctx.db.commit()
    status, body, retry = signed_call("/review", key, signing.review_payload(sid, sha, decision, why, login, at()))
    answer = site.body_of(status, body, retry, "That benchmark is not on the site, or the site does not take reviews yet")
    seen = ctx.db.get(ReviewSeen, sid) or ReviewSeen(submission_id=sid, sha256=sha)
    seen.decision, seen.decided_at = decision, now()
    ctx.db.add(seen)
    ctx.db.flush()
    url = site.own_url(answer.get("url"), seen.product_id or "")
    try:
        public, whole = public_items(seen.product_id or None)
        adopt(ctx, public, seen.product_id or None, whole)
        url = next((item["url"] for item in public if item["id"] == sid), url)
    except CommandError:
        pass
    return {"id": sid, "decision": decision, "reviewer": login, "url": url}
