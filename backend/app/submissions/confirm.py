from app.auth import local
from app.core.db import new_session
from app.engine.commands import CommandError, Identity, dispatch
from app.engine.settings import get
from app.models.submission import ReviewSeen

WORDS = {"submissions.send": "send", "reviews.queue": "load", "reviews.decide": "sign", "reviews.setup": "change"}
OUTCOMES = {"works": "Works", "partial": "Partial", "broken": "Broken", "missing": "Missing", "skip": "Skip"}


def _count(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _send(args: dict) -> dict:
    if args.get("confirm") is not True:
        raise CommandError("Nothing was sent. Look at what goes, then pass confirm: true", 422)
    shown = {k: args[k] for k in ("session", "leave_out", "copies") if args.get(k) is not None}
    found = dispatch("submissions.preview", shown, Identity(account_id=local.owner_id(), via="window"))
    if found["sent"] is not None:
        return {"done": True}
    if not found["ready"]:
        raise CommandError((found["problem"] or {}).get("message") or "This session is not ready to submit", 409)
    results = found["document"]["results"]
    outcomes = [f"{sum(r['observed'] == key for r in results)} {word}" for key, word in OUTCOMES.items() if any(r["observed"] == key for r in results)]
    extras = [_count(sum(bool(r.get("note")) for r in results), "note"), _count(len(found["document"]["shots"]), "picture")]
    suggestions = sum(bool(r.get("suggestion")) for r in results)
    extras += [_count(suggestions, "suggestion")] if suggestions else []
    github = str(args.get("github") or "").strip()
    return {
        "title": "Submit this benchmark to %s?" % found["site"], "yes": "Submit it",
        "what": "submit a benchmark to %s" % found["site"],
        "lines": [f"App: {found['name']} {found['version']} (test session {found['session']})", f"Results: {len(results)} ({', '.join(outcomes)})",
                  f"With: {', '.join(extras)}", f"From: {args.get('name')}{f', GitHub {github}' if github else ''}, shown once it is verified",
                  f"To: {found['page']}"],
    }


def _reviewer() -> str:
    db = new_session()
    try:
        return str(get(db, "review_login") or "").strip() or "no reviewer yet"
    finally:
        db.close()


def _queue(args: dict) -> dict:
    return {"title": "Load the review queue?", "yes": "Load it", "what": "read the benchmarks waiting for review",
            "lines": [f"Signed as: {_reviewer()}, with the SSH key chosen in Preferences, Account", "It reads the notes, names and pictures that wait for a review."]}


def _decide(args: dict) -> dict:
    sid = str(args.get("submission") or "").strip().lower()
    db = new_session()
    try:
        seen = db.get(ReviewSeen, sid)
        product = seen.product_id if seen is not None else ""
    finally:
        db.close()
    reason = str(args.get("reason") or "").strip()
    return {"title": "Sign this review?", "yes": "Sign it", "what": "sign a review of a benchmark",
            "lines": [f"Benchmark: {sid}{f' ({product})' if product else ''}", f"Decision: {args.get('decision')}",
                      *([f"Reason: {reason}"] if reason else []), f"Signed as: {_reviewer()}"]}


def _setup(args: dict) -> dict:
    login = str(args.get("login") or "").strip()
    lines = [f"Reviewer: {login}", f"Key: {args.get('key')}", "formai.tools checks a signature made with it."] if login else ["Nobody reviews on this computer any more."]
    return {"title": "Change who reviews on this computer?", "yes": "Change it", "what": "choose who reviews", "lines": lines}


ASK = {"submissions.send": _send, "reviews.queue": _queue, "reviews.decide": _decide, "reviews.setup": _setup}


def question(cid: str, args: dict) -> dict:
    return ASK[cid](args)
