import logging
from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import lifecycle
from app.core.db import new_session
from app.engine.commands import CommandError
from app.models.parity import Comparison, Product, Row, ShippedRow
from app.models.testing import Result, TestSession
from app.testing import scores
from app.testing.scores import in_force

log = logging.getLogger("formbench.testing")
GRADES = ("full", "partial", "none")
WORDS = {"missing": "none"}


def guided(row: Row) -> bool:
    return bool(((row.probe or {}).get("guide") or {}).get("steps"))


def checkable(row: Row) -> bool:
    probe = row.probe or {}
    return guided(row) or any(probe.get(key) for key in ("steps", "commands", "targets"))


def rows_of(db: Session, product_id: str) -> list[Row]:
    return list(db.scalars(select(Row).where(Row.product_id == product_id).order_by(Row.position, Row.id)).all())


def category_ids(comparison: Comparison | None) -> list[str]:
    return [item["id"] for item in scores.categories(comparison)]


def category_of(row: Row, ids: list[str]) -> str:
    return row.category or (ids[row.cat] if 0 <= row.cat < len(ids) else str(row.cat))


def _category(value: Any, comparison: Comparison, ids: list[str], known: set[str]) -> str | None:
    text = str(value).strip()
    if text in known:
        return text
    if text.isdigit():
        index = int(text)
        return ids[index] if index < len(ids) else None
    for found, names in zip(ids, scores.categories(comparison), strict=False):
        if text.casefold() in (names["name"].casefold(), names["short"].casefold()):
            return found
    return None


def _grades(values: list) -> list[str]:
    given = {WORDS.get(str(value).strip().casefold(), str(value).strip().casefold()) for value in values}
    unknown = sorted(given - set(GRADES))
    if unknown:
        raise CommandError(f"grades takes full, partial and none (none is Missing), not {', '.join(unknown)}", 422)
    return [grade for grade in GRADES if grade in given]


def _chosen(product: Product, every: list[Row], values: list) -> list[Row]:
    asked = {str(value).strip().removeprefix("row:") for value in values}
    found = [row for row in every if row.id in asked]
    absent = sorted(asked - {row.id for row in found})
    if absent:
        raise CommandError(f"{product.name} has no capability {', '.join(absent)}", 422)
    out = [row.id for row in found if not in_force(row)]
    if out:
        raise CommandError(f"Nothing to test in {', '.join(out[:5])}: retired, or kept for reference only", 422)
    return found


def wanted(rows: Iterable[Row], info: dict[str, Any], comparison: Comparison | None) -> list[Row]:
    force = [row for row in rows if in_force(row)]
    kind = info.get("kind")
    if kind == "all":
        return force
    if kind == "grades":
        key = scores.form_key(comparison)
        return [row for row in force if scores.grade_of(row, key) in info["grades"]]
    if kind == "categories":
        ids = category_ids(comparison)
        return [row for row in force if category_of(row, ids) in info["categories"]]
    return []


def resolve(product: Product, comparison: Comparison, every: list[Row], rows: list | None = None, grades: list | None = None,
            categories: list | None = None) -> tuple[list[str], dict[str, Any]]:
    force = [row for row in every if in_force(row)]
    found = _chosen(product, every, rows) if rows else force
    info: dict[str, Any] = {"kind": "chosen"} if rows else {"kind": "all"}
    narrowed = [rows] if rows else []
    if grades:
        info = {"kind": "grades", "grades": _grades(grades)}
        narrowed.append(grades)
        keep = {row.id for row in wanted(every, info, comparison)}
        found = [row for row in found if row.id in keep]
    if categories:
        ids = category_ids(comparison)
        known = set(ids) | {category_of(row, ids) for row in every}
        named = [(value, _category(value, comparison, ids, known)) for value in categories]
        unknown = [str(value) for value, name in named if name is None]
        if unknown:
            raise CommandError(f"{product.name} has no category {', '.join(unknown)}", 422)
        chosen = {name for _, name in named if name is not None}
        info = {"kind": "categories", "categories": sorted(chosen, key=lambda c: (ids.index(c) if c in ids else len(ids), c))}
        narrowed.append(categories)
        keep = {row.id for row in wanted(every, info, comparison)}
        found = [row for row in found if row.id in keep]
    if len(narrowed) > 1:
        info = {"kind": "chosen"}
    if found and len(found) == len(force):
        info = {"kind": "all"}
    return [row.id for row in found], info


def derive(ids: list[str], every: list[Row]) -> dict[str, Any]:
    parity = {row.id for row in every if in_force(row) and (row.section or "parity") == "parity"}
    return {"kind": "all"} if parity and parity <= set(ids) else {"kind": "chosen"}


def info_of(session: TestSession, every: list[Row]) -> dict[str, Any]:
    info = {key: value for key, value in (session.scope_info or {}).items() if key in ("kind", "grades", "categories")}
    return info if info.get("kind") else derive(list(session.scope or []), every)


def put(session: TestSession, ids: Iterable[str], info: dict[str, Any], every: list[Row]) -> bool:
    chosen = set(ids)
    order = [row.id for row in every if row.id in chosen]
    force = {row.id for row in every if in_force(row)}
    now = {**info, "rows": len(chosen & force), "of": len(force)}
    if list(session.scope or []) == order and (session.scope_info or {}) == now and session.rows_total == len(order):
        return False
    session.scope, session.scope_info, session.rows_total = order, now, len(order)
    return True


def joined(ids: set[str], info: dict[str, Any], more: set[str], other: dict[str, Any], every: list[Row]) -> dict[str, Any]:
    both = ids | more
    if both >= {row.id for row in every if in_force(row)}:
        return {"kind": "all"}
    if both == ids:
        return info
    if both == more:
        return other
    for key in ("grades", "categories"):
        if info["kind"] == other["kind"] == key:
            names = set(info[key]) | set(other[key])
            return {"kind": key, key: [n for n in GRADES if n in names] if key == "grades" else sorted(names)}
    return {"kind": "chosen"}


def widen(session: TestSession, more: Iterable[str], other: dict[str, Any], every: list[Row]) -> None:
    ids, extra = set(session.scope or []), set(more)
    put(session, ids | extra, joined(ids, info_of(session, every), extra, other, every), every)


def same(session: TestSession, ids: list[str], info: dict[str, Any], every: list[Row]) -> bool:
    held = info_of(session, every)
    return held == info if held["kind"] != "chosen" else set(session.scope or []) == set(ids)


def touched(db: Session, session: TestSession) -> set[str]:
    return set(db.scalars(select(Result.row_id).where(Result.session_id == session.id)).all()) | set(session.drafts or {})


def renew(db: Session, session: TestSession, every: list[Row], comparison: Comparison | None) -> bool:
    info = info_of(session, every)
    held = set(session.scope or [])
    keep = {row.id for row in every if in_force(row) and row.id in held} if info["kind"] == "chosen" else {
        row.id for row in wanted(every, info, comparison)}
    return put(session, keep | touched(db, session), info, every)


def renew_open(db: Session) -> int:
    changed = 0
    rows: dict[str, list[Row]] = {}
    for session in db.scalars(select(TestSession).where(TestSession.status == "open")).all():
        if session.product_id not in rows:
            rows[session.product_id] = rows_of(db, session.product_id)
        changed += renew(db, session, rows[session.product_id], scores.comparison_of(db, session.product_id))
    db.flush()
    return changed


def dto(session: TestSession) -> dict[str, Any] | None:
    info = session.scope_info or {}
    return dict(info) if info.get("kind") and info.get("rows") else None


def for_file(db: Session, session: TestSession) -> dict[str, Any] | None:
    every = rows_of(db, session.product_id)
    shipped = set(db.scalars(select(ShippedRow.row_id).where(ShippedRow.row_id.in_([row.id for row in every]))).all())
    force = {row.id for row in every if in_force(row) and row.id in shipped}
    held = force & set(session.scope or [])
    if not held:
        return None
    info = info_of(session, every)
    if info["kind"] == "all" and held != force:
        info = {"kind": "chosen"}
    told = {row.id for row in every if row.id in shipped and not row.retired_in} & touched(db, session)
    return {**info, "rows": len(held | told), "of": len(force | told)}


@lifecycle.on_startup(order=15)
def renew_on_startup() -> None:
    db = new_session()
    try:
        renew_open(db)
        db.commit()
    except Exception:
        db.rollback()
        log.exception("open test sessions keep the rows they had")
    finally:
        db.close()
