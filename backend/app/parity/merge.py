from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import now
from app.models.parity import Row, RowConflict, RowRevision, ShippedRow

PLAIN = ("feature", "baseline_note", "sources", "confidence", "scored")
EMPTY = {"feature": "", "baseline_note": "", "sources": [], "confidence": "", "scored": True}
MARKS = ("support", "source_count", "starred")
DROPPED = "row"
OPEN = "open"
KEPT = "mine"


def fields_of(values: dict[str, Any]) -> dict[str, Any]:
    grades = values.get("grades") or {}
    return {k: values[k] for k in PLAIN} | {f"grades.{lane}": cell for lane, cell in grades.items()}


def row_fields(row: Row) -> dict[str, Any]:
    return fields_of({k: getattr(row, k) for k in (*PLAIN, "grades")})


def unfold(merged: dict[str, Any], order: list[str]) -> dict[str, Any]:
    lanes = [k for k in order if k.startswith("grades.")] + sorted(k for k in merged if k.startswith("grades.") and k not in order)
    grades = {k.removeprefix("grades."): merged[k] for k in lanes if merged.get(k) is not None}
    return {k: merged[k] for k in PLAIN} | {"grades": grades}


class Known:
    def __init__(self, db: Session, comparison_id: int):
        ids = select(Row.id).where(Row.comparison_id == comparison_id)
        self.shipped = {s.row_id: s for s in db.scalars(select(ShippedRow).where(ShippedRow.row_id.in_(ids)))}
        self.history: dict[str, list[RowRevision]] = defaultdict(list)
        for rev in db.scalars(select(RowRevision).where(RowRevision.row_id.in_(ids)).order_by(RowRevision.at, RowRevision.id)):
            self.history[rev.row_id].append(rev)
        self.conflicts: dict[str, dict[str, RowConflict]] = defaultdict(dict)
        for c in db.scalars(select(RowConflict).where(RowConflict.row_id.in_(ids), RowConflict.status.in_((OPEN, KEPT)))):
            if c.status == OPEN or c.field == DROPPED:
                self.conflicts[c.row_id][c.field] = c

    def base(self, row: Row, mine: dict[str, Any]) -> dict[str, Any]:
        return self.ancestor(row, mine) | self.asked(row.id)

    def asked(self, row_id: str) -> dict[str, Any]:
        return {field: c.base for field, c in self.conflicts.get(row_id, {}).items() if c.status == OPEN and field != DROPPED}

    def ancestor(self, row: Row, mine: dict[str, Any]) -> dict[str, Any]:
        snapshot = self.shipped.get(row.id)
        if snapshot is not None:
            return snapshot.fields
        revisions = self.history.get(row.id, [])
        if any(not rev.before for rev in revisions):
            return EMPTY
        earliest: dict[str, Any] = {}
        for rev in revisions:
            earliest = {**rev.before, **earliest}
        return mine | earliest

    def edited(self, row: Row) -> bool:
        mine = row_fields(row)
        base = self.base(row, mine)
        return any(mine.get(k) != base.get(k) for k in set(mine) | set(base))

    def kept_dropped(self, row_id: str) -> bool:
        return DROPPED in self.conflicts.get(row_id, {})


def three_way(base: dict[str, Any], mine: dict[str, Any], theirs: dict[str, Any]) -> tuple[dict[str, Any], list[tuple[str, Any, Any, Any]]]:
    keys = sorted(set(mine) | set(theirs))
    picks = {k: pick(base.get(k), mine.get(k), theirs.get(k)) for k in keys}
    merged = {k: value for k, (value, _clash) in picks.items()}
    clashes = [(k, base.get(k), mine.get(k), theirs.get(k)) for k, (_value, clash) in picks.items() if clash]
    return merged, clashes


def bare(value: Any) -> Any:
    return {k: v for k, v in value.items() if k not in MARKS} if isinstance(value, dict) else value


def pick(base: Any, mine: Any, theirs: Any) -> tuple[Any, bool]:
    if mine == theirs or mine == base or bare(mine) in (bare(theirs), bare(base)):
        return theirs, False
    if bare(theirs) == bare(base):
        return with_marks(mine, theirs), False
    return mine, True


def with_marks(mine: Any, theirs: Any) -> Any:
    if not isinstance(mine, dict) or not isinstance(theirs, dict) or "starred" not in theirs or "starred" in mine or mine.get("grade") == "untested":
        return mine
    if mine.get("sources") == theirs.get("sources"):
        return {**mine, "source_count": theirs.get("source_count"), "starred": theirs["starred"]}
    return {**mine, "source_count": 0, "starred": True}


def reconcile(db: Session, known: Known, row: Row, values: dict[str, Any], revision: str) -> dict[str, Any]:
    returned(known, row.id)
    theirs = fields_of(values)
    mine = row_fields(row)
    base = known.base(row, mine)
    if all(mine.get(k) == base.get(k) for k in set(mine) | set(base)):
        settle(known, row.id, set())
        return values
    merged, clashes = three_way(base, mine, theirs)
    ask(db, known, row.id, clashes, revision)
    return values | unfold(merged, list(theirs))


def ask(db: Session, known: Known, row_id: str, clashes: list[tuple[str, Any, Any, Any]], revision: str) -> None:
    current = known.conflicts.get(row_id, {})
    for field, base, mine, theirs in clashes:
        existing = current.get(field)
        if existing is not None and existing.status == OPEN:
            existing.mine = mine
            existing.shipped = theirs
            existing.revision = revision
        else:
            db.add(RowConflict(row_id=row_id, field=field, base=base, mine=mine, shipped=theirs, revision=revision))
    settle(known, row_id, {field for field, *_rest in clashes})


def settle(known: Known, row_id: str, still: set[str]) -> None:
    for field, c in known.conflicts.get(row_id, {}).items():
        if c.status == OPEN and field != DROPPED and field not in still:
            c.status = "settled"
            c.resolved_at = now()


def returned(known: Known, row_id: str) -> None:
    dropped = known.conflicts.get(row_id, {}).get(DROPPED)
    if dropped is not None:
        dropped.status = "settled"
        dropped.resolved_at = now()


def ask_dropped(db: Session, known: Known, row: Row, revision: str) -> None:
    existing = known.conflicts.get(row.id, {}).get(DROPPED)
    if existing is not None:
        return
    db.add(RowConflict(row_id=row.id, field=DROPPED, base=row.feature, mine=row.feature, shipped=None, revision=revision))


def remember(db: Session, known: Known, row_id: str, values: dict[str, Any], revision: str) -> None:
    fields = fields_of(values)
    snapshot = known.shipped.get(row_id)
    if snapshot is None:
        db.add(ShippedRow(row_id=row_id, revision=revision, fields=fields))
    else:
        snapshot.revision = revision
        snapshot.fields = fields
