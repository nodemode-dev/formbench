import copy
import json

import pytest
from sqlalchemy import create_engine, event, select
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
def shipped():
    registry = json.loads((REPO / "data" / "registry.json").read_text(encoding="utf-8"))
    comp = json.loads((REPO / "data" / "parity" / f"{PRODUCT}.json").read_text(encoding="utf-8"))
    return registry, {PRODUCT: comp}


def _ctx(db):
    from app.engine.commands import Ctx

    return Ctx(db=db, account=None, via="cli", scopes=None, ip="", client="", operator=True)


def _add_row(db, feature):
    from app.engine import cmd_parity

    return cmd_parity.rows_create(_ctx(db), product=PRODUCT, cat=0, feature=feature, grade="full", reason="added here")["id"]


def _verify(db, row_id):
    from app.models.testing import RowVerification

    db.add(RowVerification(row_id=row_id, product_id=PRODUCT, release="1.0.0", observed="full", via="test"))
    db.flush()


def _next_release(comparisons, feature):
    comp = copy.deepcopy(comparisons[PRODUCT])
    n = len(comp["rows"]) + 1
    comp["rows"].append({**comp["rows"][-1], "id": f"{PRODUCT}.r{n:03d}", "position": n, "feature": feature})
    return {PRODUCT: comp}


def test_a_row_added_in_the_app_survives_a_new_data_release(db, shipped):
    from app.models.parity import Row
    from app.models.testing import RowVerification
    from app.parity import importer

    registry, comparisons = shipped
    importer.upsert(db, registry, comparisons)
    rid = _add_row(db, "Batch export presets")
    _verify(db, rid)
    importer.upsert(db, registry, _next_release(comparisons, "Lens correction"))
    row = db.get(Row, rid)
    assert row is not None and row.feature == "Batch export presets"
    assert row.position == len(comparisons[PRODUCT]["rows"]) + 2
    assert db.scalar(select(RowVerification.row_id)) == rid


def test_a_shipped_row_never_takes_over_a_row_added_in_the_app(db, shipped):
    from app.models.parity import Row
    from app.models.testing import RowVerification
    from app.parity import importer

    registry, comparisons = shipped
    importer.upsert(db, registry, comparisons)
    rid = _add_row(db, "Batch export presets")
    assert not rid.startswith(f"{PRODUCT}.r")
    n = len(comparisons[PRODUCT]["rows"]) + 1
    legacy = importer.rekey_row(db, db.get(Row, rid), f"{PRODUCT}.r{n:03d}")
    _verify(db, legacy.id)
    importer.upsert(db, registry, _next_release(comparisons, "Lens correction"))
    shipped_row = db.get(Row, f"{PRODUCT}.r{n:03d}")
    assert shipped_row.feature == "Lens correction"
    mine = db.scalars(select(Row).where(Row.feature == "Batch export presets")).one()
    assert mine.id != shipped_row.id
    assert db.scalar(select(RowVerification.row_id)) == mine.id


def test_a_shipped_row_dropped_from_the_data_is_still_removed(db, shipped):
    from app.models.parity import Row
    from app.parity import importer

    registry, comparisons = shipped
    importer.upsert(db, registry, comparisons)
    comp = copy.deepcopy(comparisons[PRODUCT])
    gone = comp["rows"].pop()["id"]
    importer.upsert(db, registry, {PRODUCT: comp})
    assert db.get(Row, gone) is None
