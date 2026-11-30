import os
import subprocess
import sys

import pytest
from sqlalchemy import create_engine, event, inspect, text

from conftest import BACKEND, REPO, engine_env


def _pragmas(dbapi_conn, _record):
    cur = dbapi_conn.cursor()
    cur.execute("PRAGMA foreign_keys=ON")
    cur.close()


@pytest.fixture
def old_db(tmp_path):
    from app import models
    from app.core.db import Base

    models.load_all()
    eng = create_engine(f"sqlite:///{tmp_path / 'old.db'}", future=True)
    event.listen(eng, "connect", _pragmas)
    Base.metadata.create_all(eng)
    with eng.begin() as conn:
        conn.execute(text("INSERT INTO products (id, name, kind, summary, alt_of, family_group, ranker_group, status, repository, identifier, licence, sort, registry_note, created_at, updated_at) "
                          "VALUES ('formvis', 'FormVis', '', '', '', '', 'other', 'available', '', '', 'Apache-2.0', 0, '', '2026-01-01 00:00:00', '2026-01-01 00:00:00')"))
        conn.execute(text("DROP INDEX ix_rows_product_id"))
        conn.execute(text("ALTER TABLE products DROP COLUMN registry_note"))
        conn.execute(text("ALTER TABLE products DROP COLUMN commits"))
        conn.execute(text("DROP TABLE grade_proposals"))
    yield eng
    eng.dispose()


def test_the_upgrade_adds_missing_tables_columns_and_indexes(old_db):
    from app.core import migrate

    report = migrate.run(old_db)
    insp = inspect(old_db)
    assert "grade_proposals" in insp.get_table_names()
    columns = {c["name"] for c in insp.get_columns("products")}
    assert {"registry_note", "commits"} <= columns
    assert "ix_rows_product_id" in {i["name"] for i in insp.get_indexes("rows")}
    assert report["tables"] == ["grade_proposals"]
    assert sorted(report["columns"]) == ["products.commits", "products.registry_note"]
    assert report["indexes"] == ["ix_rows_product_id"]


def test_the_upgrade_keeps_existing_rows_and_fills_defaults(old_db):
    from app.core import migrate

    migrate.run(old_db)
    with old_db.connect() as conn:
        row = conn.execute(text("SELECT id, name, registry_note, commits FROM products")).one()
    assert row == ("formvis", "FormVis", "", None)


def test_a_second_upgrade_changes_nothing(old_db):
    from app.core import migrate

    migrate.run(old_db)
    again = migrate.run(old_db)
    assert again == {"tables": [], "columns": [], "indexes": [], "skipped": []}


def test_the_upgrade_never_drops_what_the_models_no_longer_name(old_db):
    from app.core import migrate

    with old_db.begin() as conn:
        conn.execute(text("CREATE TABLE kept_aside (id INTEGER PRIMARY KEY)"))
        conn.execute(text("ALTER TABLE rows ADD COLUMN kept_note TEXT"))
    migrate.run(old_db)
    insp = inspect(old_db)
    assert "kept_aside" in insp.get_table_names()
    assert "kept_note" in {c["name"] for c in insp.get_columns("rows")}


def test_formbench_migrate_runs_the_same_upgrade(tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    env = engine_env(data, 0)
    eng = create_engine(f"sqlite:///{data / 'formbench.db'}", future=True)
    from app import models
    from app.core.db import Base

    models.load_all()
    Base.metadata.create_all(eng)
    with eng.begin() as conn:
        conn.execute(text("ALTER TABLE products DROP COLUMN registry_note"))
    eng.dispose()
    script = (REPO / "formbench").read_text(encoding="utf-8")
    assert "alembic" not in script
    out = subprocess.run([sys.executable, "-m", "app.cli", "migrate"], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=120)
    assert out.returncode == 0, out.stderr
    assert "products.registry_note" in out.stdout
    eng = create_engine(f"sqlite:///{data / 'formbench.db'}", future=True)
    assert "registry_note" in {c["name"] for c in inspect(eng).get_columns("products")}
    eng.dispose()
    assert os.path.isfile(data / "formbench.db")
