from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.engine.commands import CommandError
from app.models.account import Account
from app.models.parity import Product, Row
from app.models.report import Comment, Report
from app.models.social import Poll
from app.models.testing import TestSession
from app.models.ticket import Ticket

Resolver = Callable[[Session, str], dict[str, Any] | None]
KINDS: dict[str, Resolver] = {}


def register(kind: str, resolver: Resolver) -> None:
    KINDS[kind] = resolver


def parse(ref: str) -> tuple[str, str]:
    kind, sep, key = (ref or "").partition(":")
    if not sep or not key or kind not in KINDS:
        raise CommandError(f"unknown target {ref!r}; use one of {', '.join(sorted(KINDS))} as kind:id", 422)
    return kind, key


def resolve(db: Session, ref: str) -> dict[str, Any] | None:
    kind, key = parse(ref)
    found = KINDS[kind](db, key)
    if found is not None:
        found.setdefault("ref", ref)
        found.setdefault("kind", kind)
    return found


def require(db: Session, ref: str) -> dict[str, Any]:
    found = resolve(db, ref)
    if found is None:
        raise CommandError(f"{ref} was not found", 404)
    return found


def _int(key: str) -> int | None:
    return int(key) if key.isdigit() else None


def _product(db: Session, key: str) -> dict | None:
    p = db.get(Product, key)
    return None if p is None else {"title": p.name, "url": f"/compare/{p.id}", "product": p.id, "owner": None}


def _row(db: Session, key: str) -> dict | None:
    r = db.get(Row, key)
    return None if r is None else {"title": r.feature, "url": f"/compare/{r.product_id}?row={r.id}", "product": r.product_id, "owner": None}


def _report(db: Session, key: str) -> dict | None:
    rid = _int(key)
    r = db.get(Report, rid) if rid is not None else None
    if r is None:
        return None
    return {"title": r.title, "url": f"/reports/{r.id}", "product": r.product_id, "owner": r.author_id, "hidden": r.hidden}


def _comment(db: Session, key: str) -> dict | None:
    cid = _int(key)
    c = db.get(Comment, cid) if cid is not None else None
    if c is None:
        return None
    parent = resolve(db, c.target) or {}
    return {"title": parent.get("title", "comment"), "url": f"{parent.get('url', '/')}#comment-{c.id}", "product": parent.get("product"),
            "owner": c.account_id, "hidden": c.hidden, "parent": c.target}


def _poll(db: Session, key: str) -> dict | None:
    pid = _int(key)
    p = db.get(Poll, pid) if pid is not None else None
    return None if p is None else {"title": p.question, "url": f"/polls/{p.id}", "product": p.product_id, "owner": p.created_by, "hidden": p.hidden}


def _session(db: Session, key: str) -> dict | None:
    sid = _int(key)
    s = db.get(TestSession, sid) if sid is not None else None
    return None if s is None else {"title": f"Test session {s.id}", "url": f"/test/{s.id}", "product": s.product_id, "owner": s.account_id}


def _account(db: Session, key: str) -> dict | None:
    a = db.query(Account).filter(Account.handle == key).one_or_none()
    return None if a is None else {"title": a.display_name or a.handle, "url": f"/u/{a.handle}", "product": None, "owner": a.id}


def _ticket(db: Session, key: str) -> dict | None:
    tid = _int(key)
    t = db.get(Ticket, tid) if tid is not None else None
    if t is None:
        return None
    return {"title": f"{t.repo}#{t.number}" if t.number else t.repo, "url": f"/reports/{t.report_id}", "product": None, "owner": t.created_by}


for _kind, _fn in (("product", _product), ("row", _row), ("report", _report), ("comment", _comment), ("poll", _poll),
                   ("session", _session), ("account", _account), ("ticket", _ticket)):
    register(_kind, _fn)
