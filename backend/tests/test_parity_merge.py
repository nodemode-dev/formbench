import copy
import json

import pytest
from sqlalchemy import create_engine, delete, event, select
from sqlalchemy.orm import sessionmaker

from conftest import REPO

PRODUCT = "formvis"


def _pragmas(dbapi_conn, _record):
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


@pytest.fixture
def db():
    from app import models
    from app.core.db import Base

    models.load_all()
    eng = create_engine("sqlite://", future=True)
    event.listen(eng, "connect", _pragmas)
    Base.metadata.create_all(eng)
    session = sessionmaker(bind=eng, future=True)()
    yield session
    session.close()
    eng.dispose()


@pytest.fixture
def shipped(db):
    from app.parity import importer

    registry = json.loads((REPO / "data" / "registry.json").read_text(encoding="utf-8"))
    comp = json.loads((REPO / "data" / "parity" / f"{PRODUCT}.json").read_text(encoding="utf-8"))
    importer.upsert(db, registry, {PRODUCT: comp})
    return registry, comp


def _ctx(db):
    from app.engine.commands import Ctx

    return Ctx(db=db, account=None, via="cli", scopes=None, ip="", client="", operator=True)


def _lane(comp):
    keys = [lane["key"] for lane in comp["lanes"]]
    return "m" if "m" in keys else next(lane["key"] for lane in comp["lanes"] if lane.get("kind") == "form")


def _edit(db, row, **changes):
    from app.engine import cmd_parity

    return cmd_parity.rows_update(_ctx(db), row=row, reason="checked by hand", **changes)


def _release(comp, change):
    nxt = copy.deepcopy(comp)
    nxt["revision"] = "next"
    change(nxt["rows"])
    return nxt


def _load(db, registry, comp):
    from app.parity import importer

    return importer.upsert(db, registry, {PRODUCT: comp})


def _open(db):
    from app.engine import cmd_updates

    return cmd_updates.updates_list(_ctx(db))


def _other_grade(grade):
    return "partial" if grade != "partial" else "full"


def test_an_untouched_row_takes_every_shipped_value(db, shipped):
    from app.models.parity import Row

    registry, comp = shipped
    first = comp["rows"][0]["id"]

    def change(rows):
        rows[0]["baseline_note"] = "Shipped wording"

    _load(db, registry, _release(comp, change))
    assert db.get(Row, first).baseline_note == "Shipped wording"
    assert _open(db) == []


def test_a_local_edit_is_kept_and_other_shipped_fields_arrive(db, shipped):
    from app.models.parity import Row

    registry, comp = shipped
    lane = _lane(comp)
    first = comp["rows"][0]
    mine = _other_grade(first["grades"][lane]["grade"])
    _edit(db, first["id"], lane=lane, grade=mine, evidence="Seen in 2.0")

    def change(rows):
        rows[0]["baseline_note"] = "Shipped wording"

    _load(db, registry, _release(comp, change))
    row = db.get(Row, first["id"])
    assert row.grades[lane] == {**first["grades"][lane], "grade": mine, "evidence": "Seen in 2.0"}
    assert row.baseline_note == "Shipped wording"
    assert _open(db) == []


def test_a_release_that_only_adds_its_count_of_sources_asks_nothing_and_marks_the_edited_grade(db, shipped):
    from app.models.parity import Row

    registry, comp = shipped
    lane = _lane(comp)
    first = comp["rows"][0]
    mine = _other_grade(first["grades"][lane]["grade"])
    _edit(db, first["id"], lane=lane, grade=mine, evidence="Seen in 2.0")

    def change(rows):
        for row in rows:
            row["grades"] = {k: {**cell, "source_count": 1, "starred": True} for k, cell in row["grades"].items()}

    _load(db, registry, _release(comp, change))
    got = db.get(Row, first["id"]).grades[lane]
    assert (got["grade"], got["evidence"], got["source_count"], got["starred"]) == (mine, "Seen in 2.0", 1, True)
    assert _open(db) == []


def test_the_same_change_on_both_sides_is_not_asked(db, shipped):
    registry, comp = shipped
    first = comp["rows"][0]
    _edit(db, first["id"], feature="Renamed the same way")

    def change(rows):
        rows[0]["feature"] = "Renamed the same way"

    _load(db, registry, _release(comp, change))
    assert _open(db) == []


def _conflicting(db, shipped):
    registry, comp = shipped
    first = comp["rows"][0]
    _edit(db, first["id"], feature="My wording")

    def change(rows):
        rows[0]["feature"] = "Shipped wording"

    nxt = _release(comp, change)
    _load(db, registry, nxt)
    return registry, nxt, first["id"]


def test_a_field_changed_on_both_sides_is_asked_and_keeps_the_local_value_meanwhile(db, shipped):
    from app.models.parity import Row

    _registry, _nxt, rid = _conflicting(db, shipped)
    assert db.get(Row, rid).feature == "My wording"
    items = _open(db)
    assert [(c["row"], c["field"], c["mine"], c["shipped"]) for c in items] == [(rid, "feature", "My wording", "Shipped wording")]
    assert items[0]["base"] == shipped[1]["rows"][0]["feature"]


def test_taking_the_shipped_value_applies_it_and_is_not_asked_again(db, shipped):
    from app.engine import cmd_updates
    from app.models.parity import Row, RowRevision

    registry, nxt, rid = _conflicting(db, shipped)
    cmd_updates.updates_resolve(_ctx(db), conflict=_open(db)[0]["id"], choice="shipped")
    assert db.get(Row, rid).feature == "Shipped wording"
    assert db.scalar(select(RowRevision).where(RowRevision.row_id == rid).order_by(RowRevision.id.desc())).after == {"feature": "Shipped wording"}
    _load(db, registry, nxt)
    assert _open(db) == []

    def change(rows):
        rows[0]["feature"] = "Later shipped wording"

    _load(db, registry, _release(nxt, change))
    assert db.get(Row, rid).feature == "Later shipped wording"
    assert _open(db) == []


def test_keeping_the_local_value_is_remembered(db, shipped):
    from app.engine import cmd_updates
    from app.models.parity import Row

    registry, nxt, rid = _conflicting(db, shipped)
    cmd_updates.updates_resolve(_ctx(db), conflict=_open(db)[0]["id"], choice="mine")
    _load(db, registry, nxt)
    assert db.get(Row, rid).feature == "My wording"
    assert _open(db) == []


def test_a_resolved_question_cannot_be_answered_twice(db, shipped):
    from app.engine import cmd_updates
    from app.engine.commands import CommandError

    _conflicting(db, shipped)
    cid = _open(db)[0]["id"]
    cmd_updates.updates_resolve(_ctx(db), conflict=cid, choice="mine")
    with pytest.raises(CommandError):
        cmd_updates.updates_resolve(_ctx(db), conflict=cid, choice="shipped")


def test_an_older_database_without_shipped_copies_merges_from_its_history(db, shipped):
    from app.models.parity import Row, ShippedRow

    registry, comp = shipped
    first = comp["rows"][0]
    _edit(db, first["id"], feature="My wording")
    db.execute(delete(ShippedRow))

    def change(rows):
        rows[0]["baseline_note"] = "Shipped wording"
        rows[1]["feature"] = "Shipped feature"

    _load(db, registry, _release(comp, change))
    row = db.get(Row, first["id"])
    assert (row.feature, row.baseline_note) == ("My wording", "Shipped wording")
    assert db.get(Row, comp["rows"][1]["id"]).feature == "Shipped feature"
    assert _open(db) == []


def test_an_edited_row_dropped_from_the_shipped_data_is_kept_and_asked(db, shipped):
    from app.engine import cmd_updates
    from app.models.parity import Row

    registry, comp = shipped
    last = comp["rows"][-1]["id"]
    _edit(db, last, feature="My wording")
    nxt = _release(comp, lambda rows: rows.pop())
    _load(db, registry, nxt)
    assert db.get(Row, last) is not None
    items = _open(db)
    assert [(c["row"], c["field"]) for c in items] == [(last, "row")]
    _load(db, registry, nxt)
    assert db.get(Row, last) is not None
    assert len(_open(db)) == 1
    cmd_updates.updates_resolve(_ctx(db), conflict=items[0]["id"], choice="shipped")
    assert db.get(Row, last) is None


def test_a_kept_dropped_row_stays_after_the_next_load(db, shipped):
    from app.engine import cmd_updates
    from app.models.parity import Row

    registry, comp = shipped
    last = comp["rows"][-1]["id"]
    _edit(db, last, feature="My wording")
    nxt = _release(comp, lambda rows: rows.pop())
    _load(db, registry, nxt)
    cmd_updates.updates_resolve(_ctx(db), conflict=_open(db)[0]["id"], choice="mine")
    _load(db, registry, nxt)
    assert db.get(Row, last).feature == "My wording"
    assert _open(db) == []


def test_an_open_question_stays_open_when_the_same_data_loads_again(db, shipped):
    from app.models.parity import Row

    registry, nxt, rid = _conflicting(db, shipped)
    _load(db, registry, nxt)
    assert db.get(Row, rid).feature == "My wording"
    assert [(c["row"], c["field"], c["shipped"]) for c in _open(db)] == [(rid, "feature", "Shipped wording")]


def test_an_open_question_stays_open_when_later_data_leaves_the_field_alone(db, shipped):
    from app.models.parity import Row

    registry, nxt, rid = _conflicting(db, shipped)

    def change(rows):
        rows[0]["baseline_note"] = "Later shipped note"

    _load(db, registry, _release(nxt, change))
    row = db.get(Row, rid)
    assert (row.feature, row.baseline_note) == ("My wording", "Later shipped note")
    items = _open(db)
    assert [(c["field"], c["base"], c["shipped"]) for c in items] == [("feature", shipped[1]["rows"][0]["feature"], "Shipped wording")]


def test_an_open_question_settles_when_later_data_matches_the_local_value(db, shipped):
    from app.models.parity import Row

    registry, nxt, rid = _conflicting(db, shipped)

    def change(rows):
        rows[0]["feature"] = "My wording"

    _load(db, registry, _release(nxt, change))
    assert db.get(Row, rid).feature == "My wording"
    assert _open(db) == []
