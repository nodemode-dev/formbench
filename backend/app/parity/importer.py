import json
import os
from pathlib import Path
from typing import Any

from sqlalchemy import PrimaryKeyConstraint, UniqueConstraint, delete, exists, func, literal, select, update
from sqlalchemy.orm import Session

from app.core import config
from app.core.db import Base
from app.models.parity import POINTS, Comparison, Product, Row, RowRevision, Source
from app.parity import merge, pages, sections, tracker

ROW_FIELDS = ("position", "cat", "feature", "baseline_note", "sources", "confidence", "scored", "beyond", "dist", "added_in", "grades", "extra")

ADDITIONS = {
    "formpdf": {"name": "FormPDF", "alt_of": "Acrobat", "kind": "pdf", "summary": "PDF reading, editing, forms and signing on your own machine."},
    "formref": {"name": "FormRef", "alt_of": "PureRef", "kind": "reference", "summary": "Reference boards for artists: collect, arrange and view images."},
    "formsculpt": {"name": "FormSculpt", "alt_of": "ZBrush", "kind": "sculpt", "summary": "Digital sculpting and 3D modelling."},
    "format": {"name": "Format", "alt_of": "", "kind": "format", "summary": "The shared file formats behind the Form apps."},
    "formbench": {"name": "FormBench", "alt_of": "", "kind": "ranker", "summary": "Open parity tracking for the Form apps, graded by testers."},
}
FAMILY = {
    "formmcp": {"name": "formMCP", "alt_of": "", "kind": "connect", "summary": "One MCP connection from Claude Code, Codex and Cursor to every Form app.",
                "identifier": "ai.nodemode.formmcp", "repository": "https://github.com/nodemode-dev/formMCP"},
    "formskills": {"name": "formskills", "alt_of": "", "kind": "skill", "group": "next", "status": "in-development", "licence": "Apache-2.0",
                   "summary": "The Form apps' released skills: read them, download them, keep your own edits.",
                   "identifier": "ai.nodemode.formskills", "repository": "https://github.com/nodemode-dev/formskills"},
}
RENAMED = {"formskill": "formskills"}
GROUP_TITLES = {"adobe": "Adobe alts", "other": "Other alts", "tools": "Family tools", "active": "Active development"}


def registry_path() -> Path:
    return config.REPO_DATA_DIR / "registry.json"


def parity_dir() -> Path:
    return config.REPO_DATA_DIR / "parity"


def shipped_revision() -> str | None:
    try:
        return json.loads(registry_path().read_text(encoding="utf-8")).get("revision")
    except (OSError, ValueError):
        return None


def dumps(value: Any) -> str:
    return json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def lane_score(rows: list[dict[str, Any]], key: str) -> dict[str, Any]:
    full = partial = none = 0
    for r in rows:
        if not r.get("scored", True):
            continue
        cell = (r.get("grades") or {}).get(key)
        if cell is None:
            continue
        grade = cell.get("grade")
        if grade == "full":
            full += 1
        elif grade == "partial":
            partial += 1
        else:
            none += 1
    n = full + partial + none
    pts = full * POINTS["full"] + partial * POINTS["partial"]
    return {"pts": pts, "n": n, "full": full, "partial": partial, "none": none, "pct": round(pts / n * 100, 1) if n else 0.0}


SHELVED = frozenset({"formsim", "formui", "formapp"})


def build_registry(t: tracker.Tracker) -> dict[str, Any]:
    base = json.loads((config.REPO_DATA_DIR / "legacy" / "formai-products.json").read_text(encoding="utf-8"))
    by_id = {p["id"]: p for p in base["products"]}
    commits = {c[0]: c for c in t.commits}
    products: dict[str, dict[str, Any]] = {}
    sort = 0
    for item in t.items():
        pid = tracker.LEGACY_TO_ID.get(item["id"], item["id"])
        src = {**(by_id.get(pid) or ADDITIONS.get(pid) or {}), **FAMILY.get(pid, {})}
        sort += 10
        built = bool(item.get("built"))
        counted = commits.get(item["name"])
        products[pid] = {
            "id": pid,
            "name": FAMILY.get(pid, {}).get("name", item["name"]),
            "kind": src.get("kind", ""),
            "summary": src.get("summary") or item.get("desc", ""),
            "alt_of": src.get("alt_of") or item.get("base") or "",
            "family_group": src.get("group", ""),
            "ranker_group": item["group"],
            "status": src.get("status") or ("available" if built else "in-development"),
            "repository": src.get("repository", ""),
            "identifier": src.get("identifier", ""),
            "licence": src.get("licence", "Apache-2.0"),
            "hue": None,
            "sort": sort,
            "legacy_id": item["id"],
            "release_version": counted[1] if counted else None,
            "release_date": None,
            "release_url": None,
            "commits": counted[2] if counted else None,
            "commits_counted_at": t.revision if counted else None,
            "registry_note": item.get("status", ""),
        }
    for pid, p in by_id.items():
        if pid in products or pid in SHELVED or pid in RENAMED:
            continue
        sort += 10
        products[pid] = {
            "id": pid, "name": p["name"], "kind": p.get("kind", ""), "summary": p.get("summary", ""), "alt_of": p.get("alt_of", ""),
            "family_group": p.get("group", ""), "ranker_group": "active", "status": p.get("status", "in-development"),
            "repository": p.get("repository", ""), "identifier": p.get("identifier", ""), "licence": p.get("licence", "Apache-2.0"),
            "hue": None, "sort": sort, "legacy_id": None, "release_version": None, "release_date": None, "release_url": None,
            "commits": None, "commits_counted_at": None, "registry_note": "",
        }
    for pid, p in ADDITIONS.items():
        if pid in products or pid == "formbench":
            continue
        sort += 10
        products[pid] = {
            "id": pid, "name": p["name"], "kind": p["kind"], "summary": p["summary"], "alt_of": p["alt_of"], "family_group": "",
            "ranker_group": "active", "status": "available", "repository": "", "identifier": "", "licence": "Apache-2.0",
            "hue": None, "sort": sort, "legacy_id": None, "release_version": None, "release_date": None, "release_url": None,
            "commits": None, "commits_counted_at": None, "registry_note": "",
        }
    return {"format": "formbench-registry", "format_version": 1, "revision": t.revision,
            "groups": [{"id": g, "label": GROUP_TITLES[g]} for g in tracker.GROUP_ORDER],
            "products": sorted(products.values(), key=lambda p: p["sort"])}


def t_base(t: tracker.Tracker, legacy_id: str) -> str:
    return next((str(i.get("base") or "") for i in t.items() if i["id"] == legacy_id), "")


def build_comparison(t: tracker.Tracker, legacy_id: str, product: dict[str, Any]) -> dict[str, Any]:
    scores = t.scores[legacy_id]
    page = pages.adapt(legacy_id, product["id"], product["name"], t.pages[legacy_id], scores)
    named = str(scores.get("baseline", {}).get("name") or "")
    baseline = named if named and named.lower() != "sources" else str(t_base(t, legacy_id) or product["alt_of"])
    rows = []
    for i, r in enumerate(page.rows, 1):
        rows.append({"id": f"{product['id']}.r{i:03d}", "position": i, **r})
    check_rows = []
    for s in scores.get("rows", []):
        key = next((lane["key"] for lane in page.lanes if pages.canon_key(lane["name"]) == pages.canon_key(s["name"])), None)
        check_rows.append({"key": key, **{k: s[k] for k in ("name", "pts", "n", "full", "partial", "none") if k in s}})
    refsc = scores.get("refsc") or {}
    refs = [{"ref": k, "pct": v} for k, v in refsc.items() if isinstance(v, (int, float))] if isinstance(refsc, dict) else []
    return {
        "product": product["id"],
        "legacy_id": legacy_id,
        "title": page.title,
        "h1": str(scores.get("h1") or ""),
        "baseline": {"name": baseline, "note": str(scores.get("baseline", {}).get("note") or ""), "extra": []},
        "revision": t.revision,
        "tested_version": page.tested_version,
        "lanes": page.lanes,
        "categories": page.categories,
        "sections": sections.build(page, baseline),
        "refs": refs,
        "legacy": page.legacy,
        "score_check": {"h1": scores.get("h1"), "baseline": scores.get("baseline"), "rows": check_rows},
        "sources": sorted(page.sources.values(), key=lambda s: s["tag"]),
        "rows": rows,
    }


def build_all(t: tracker.Tracker) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    registry = build_registry(t)
    by_id = {p["id"]: p for p in registry["products"]}
    comparisons = {}
    for legacy_id in sorted(t.pages):
        pid = tracker.LEGACY_TO_ID[legacy_id]
        comparisons[pid] = build_comparison(t, legacy_id, by_id[pid])
    return registry, comparisons


def export_registry_path() -> Path:
    return config.EXPORT_DATA_DIR / "registry.json"


def export_parity_dir() -> Path:
    return config.EXPORT_DATA_DIR / "parity"


def write_text_atomic(path: Path, text: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        temp.write_text(text, encoding="utf-8")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
    return path


def write_json(registry: dict[str, Any], comparisons: dict[str, dict[str, Any]]) -> list[str]:
    out = []
    for pid, comp in comparisons.items():
        out.append(write_text_atomic(export_parity_dir() / f"{pid}.json", dumps(comp)))
    out.insert(0, write_text_atomic(export_registry_path(), dumps(registry)))
    return [str(p) for p in out]


def read_files(only: str | None = None) -> tuple[dict[str, Any], dict[str, dict[str, Any]]]:
    registry = json.loads(registry_path().read_text(encoding="utf-8"))
    comparisons = {}
    for path in sorted(parity_dir().glob("*.json")):
        if only and path.stem != only:
            continue
        comparisons[path.stem] = json.loads(path.read_text(encoding="utf-8"))
    return registry, comparisons


def upsert(db: Session, registry: dict[str, Any], comparisons: dict[str, dict[str, Any]], only: str | None = None) -> dict[str, int]:
    counts = {"products": 0, "comparisons": 0, "rows": 0, "sources": 0}
    incoming = {p["id"] for p in registry["products"]}
    for old, new in RENAMED.items():
        stale = db.get(Product, old)
        if stale is not None and new in incoming and db.scalar(select(Comparison).where(Comparison.product_id == old)) is None:
            db.delete(stale)
    db.flush()
    for p in registry["products"]:
        if only and p["id"] != only:
            continue
        existing = db.get(Product, p["id"])
        if existing is None:
            db.add(Product(**p))
        else:
            for k, v in p.items():
                setattr(existing, k, v)
        counts["products"] += 1
    db.flush()
    for pid, c in comparisons.items():
        if only and pid != only:
            continue
        comp = db.scalar(select(Comparison).where(Comparison.product_id == pid))
        fields = {k: c[k] for k in ("title", "h1", "revision", "tested_version", "lanes", "categories", "sections", "refs", "legacy", "score_check")}
        fields.update(baseline_name=c["baseline"]["name"], baseline_note=c["baseline"]["note"], baseline_extra=c["baseline"]["extra"])
        if comp is None:
            comp = Comparison(product_id=pid, **fields)
            db.add(comp)
            db.flush()
        else:
            for k, v in fields.items():
                setattr(comp, k, v)
        counts["comparisons"] += 1
        db.execute(delete(Source).where(Source.comparison_id == comp.id))
        for s in c["sources"]:
            db.add(Source(comparison_id=comp.id, **s))
            counts["sources"] += 1
        rows = {r.id: r for r in db.scalars(select(Row).where(Row.comparison_id == comp.id))}
        local = local_row_ids(db, comp.id)
        moved = {}
        for r in c["rows"]:
            mine = rows.get(r["id"])
            if mine is not None and r["id"] in local and mine.feature != r["feature"]:
                moved[r["id"]] = rekey_row(db, mine, next_local_row_id(db, pid))
        old = {rid: row for rid, row in rows.items() if rid not in moved} | {row.id: row for row in moved.values()}
        local = local | {row.id for row in moved.values()}
        known = merge.Known(db, comp.id)
        keep = {r["id"] for r in c["rows"]}
        dropped = {rid for rid, row in old.items() if rid not in keep and rid not in local and (known.kept_dropped(rid) or known.edited(row))}
        local = local | dropped
        shipped = {r["id"]: {k: r[k] for k in ROW_FIELDS} for r in c["rows"]}
        for rid, values in shipped.items():
            if rid in old:
                for k, v in merge.reconcile(db, known, old[rid], values, c["revision"]).items():
                    setattr(old[rid], k, v)
            else:
                db.add(Row(id=rid, comparison_id=comp.id, product_id=pid, **values))
            counts["rows"] += 1
        db.flush()
        for rid, values in shipped.items():
            merge.remember(db, known, rid, values, c["revision"])
        for rid in sorted(dropped):
            merge.ask_dropped(db, known, old[rid], c["revision"])
        kept = sorted((row for rid, row in old.items() if rid not in keep and rid in local), key=lambda row: (row.position, row.id))
        last = max((r["position"] for r in c["rows"]), default=0)
        for i, row in enumerate(kept, 1):
            row.position = last + i
        for rid, row in old.items():
            if rid not in keep and rid not in local:
                db.delete(row)
    db.flush()
    return counts


def local_row_ids(db: Session, comparison_id: int) -> set[str]:
    found = db.execute(select(RowRevision.row_id, RowRevision.before).join(Row, Row.id == RowRevision.row_id).where(Row.comparison_id == comparison_id))
    return {rid for rid, before in found if not before}


def next_local_row_id(db: Session, product: str) -> str:
    n = (db.scalar(select(func.count()).select_from(Row).where(Row.id.like(f"{product}.u%"))) or 0) + 1
    while db.get(Row, f"{product}.u{n:03d}") is not None:
        n += 1
    return f"{product}.u{n:03d}"


def rekey_row(db: Session, row: Row, new_id: str) -> Row:
    old_id = row.id
    fields = {c.name: getattr(row, c.name) for c in Row.__table__.columns if c.name != "id"}
    copy = Row(id=new_id, **fields)
    db.add(copy)
    db.flush()
    for table in Base.metadata.sorted_tables:
        for fk in table.foreign_keys:
            if fk.column.table is Row.__table__ and fk.column.name == "id":
                db.execute(update(table).where(fk.parent == old_id).values({fk.parent.name: new_id}))
    retarget(db, f"row:{old_id}", f"row:{new_id}")
    db.delete(row)
    db.flush()
    db.expire_all()
    return copy


def target_tables() -> list:
    return [t for t in Base.metadata.sorted_tables if "target" in t.columns]


def retarget(db: Session, old: str, new: str) -> None:
    for table in target_tables():
        column = table.c.target
        for constraint in table.constraints:
            names = [c.name for c in getattr(constraint, "columns", [])]
            if not isinstance(constraint, (UniqueConstraint, PrimaryKeyConstraint)) or "target" not in names:
                continue
            others = [n for n in names if n != "target"]
            if not others:
                continue
            twin = table.alias()
            clash = exists(select(literal(1)).select_from(twin).where(twin.c.target == new, *[twin.c[n] == table.c[n] for n in others]))
            db.execute(delete(table).where(column == old, clash))
        db.execute(update(table).where(column == old).values(target=new))


BOOKKEEPING = ("shipped_rows", "row_conflicts")


def has_community(db: Session, row_id: str) -> bool:
    for table in Base.metadata.sorted_tables:
        if table.name in BOOKKEEPING:
            continue
        for fk in table.foreign_keys:
            if fk.column.table is Row.__table__ and fk.column.name == "id":
                if db.execute(select(literal(1)).select_from(table).where(fk.parent == row_id).limit(1)).first() is not None:
                    return True
    for table in target_tables():
        if db.execute(select(literal(1)).select_from(table).where(table.c.target == f"row:{row_id}").limit(1)).first() is not None:
            return True
    return False
