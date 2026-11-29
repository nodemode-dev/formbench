import json
import logging
from datetime import datetime
from typing import Any

from sqlalchemy import Column, Index, Table, inspect, literal, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError

from app.core.db import Base

log = logging.getLogger("formbench.migrate")

SCALARS = (str, int, float, bool)


def run(eng: Engine) -> dict[str, list[str]]:
    from app import models

    models.load_all()
    before = set(inspect(eng).get_table_names())
    Base.metadata.create_all(eng)
    tables = sorted(name for name in Base.metadata.tables if name not in before)
    existing = [t for t in Base.metadata.sorted_tables if t.name in before]
    columns = [add_column(eng, t, c) for t in existing for c in missing_columns(eng, t)]
    indexes = [add_index(eng, t, i) for t in existing for i in missing_indexes(eng, t)]
    report = {
        "tables": tables,
        "columns": [name for name, ok in columns if ok],
        "indexes": [name for name, ok in indexes if ok],
        "skipped": [name for name, ok in columns + indexes if not ok],
    }
    if any(report.values()):
        log.info("schema upgraded", extra={"report": report})
    return report


def missing_columns(eng: Engine, table: Table) -> list[Column]:
    have = {c["name"] for c in inspect(eng).get_columns(table.name)}
    return [c for c in table.columns if c.name not in have]


def missing_indexes(eng: Engine, table: Table) -> list[Index]:
    have = {i["name"] for i in inspect(eng).get_indexes(table.name)}
    return [i for i in table.indexes if i.name not in have]


def default_value(column: Column) -> Any:
    if column.default is None:
        return None
    arg = column.default.arg
    if not callable(arg):
        return arg
    try:
        return arg(None)
    except Exception:
        return None


def default_sql(eng: Engine, column: Column) -> str | None:
    value = default_value(column)
    if isinstance(value, (list, dict)):
        value = json.dumps(value)
    elif isinstance(value, datetime):
        value = value.isoformat(sep=" ")
    if not isinstance(value, SCALARS):
        return None
    return str(literal(value).compile(dialect=eng.dialect, compile_kwargs={"literal_binds": True}))


def column_sql(eng: Engine, column: Column) -> str:
    q = eng.dialect.identifier_preparer
    parts = [q.quote(column.name), column.type.compile(dialect=eng.dialect)]
    default = default_sql(eng, column)
    if default is not None:
        parts = [*parts, f"DEFAULT {default}", *([] if column.nullable else ["NOT NULL"])]
    else:
        parts = [*parts, *references_sql(eng, column)]
    return " ".join(parts)


def references_sql(eng: Engine, column: Column) -> list[str]:
    q = eng.dialect.identifier_preparer
    out: list[str] = []
    for fk in column.foreign_keys:
        clause = f"REFERENCES {q.format_table(fk.column.table)} ({q.quote(fk.column.name)})"
        out = [*out, clause + (f" ON DELETE {fk.ondelete}" if fk.ondelete else "")]
    return out[:1]


def add_column(eng: Engine, table: Table, column: Column) -> tuple[str, bool]:
    name = f"{table.name}.{column.name}"
    if column.primary_key or column.unique:
        return name, False
    q = eng.dialect.identifier_preparer
    try:
        with eng.begin() as conn:
            conn.execute(text(f"ALTER TABLE {q.format_table(table)} ADD COLUMN {column_sql(eng, column)}"))
    except DBAPIError as exc:
        present = column.name in {c["name"] for c in inspect(eng).get_columns(table.name)}
        if not present:
            log.warning("column not added", extra={"column": name, "error": str(exc)})
        return name, present
    return name, True


def add_index(eng: Engine, table: Table, index: Index) -> tuple[str, bool]:
    try:
        index.create(eng, checkfirst=True)
    except DBAPIError as exc:
        log.warning("index not added", extra={"index": index.name, "table": table.name, "error": str(exc)})
        return str(index.name), False
    return str(index.name), True
