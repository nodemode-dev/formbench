import hashlib
import json
import logging
import os
import re
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core import config
from app.core.db import Base, iso, now
from app.models.parity import (POINTS, Comparison, GradeProposal, ParityRelease, Product, Row, RowConflict, RowRevision,
                               ShippedRow, Source)
from app.parity import importer, merge, versions
from app.version import VERSION

log = logging.getLogger("formbench.parity")

FORMAT = "formai-parity-release"
FORMAT_VERSION = 1
STALE_DAYS = 30
STARRED_SHARE = 0.5
SOURCES_NEEDED = 3
RANK_COVERAGE = 90.0
MAX_BYTES = 64 * 1024 * 1024
TIMEOUT = 20
FILE_NAME = re.compile(r"^formai-parity-(\d{4}\.\d{1,2}\.\d{1,2})\.json$")
ROW_KEYS = ("id", "section", "category", "feature", "baseline_note", "scored", "grades", "sources", "gap", "probe", "history",
            "added_in", "retired_in", "confidence")
FIELDS = (*importer.ROW_FIELDS, "section", "category", "gap", "probe", "history", "retired_in")


class ReleaseError(Exception):
    pass


def bundled_dir() -> Path:
    return config.REPO_DATA_DIR / "release"


def cache_dir() -> Path:
    return config.DATA_DIR / "releases"


def version_key(version: str | None) -> tuple:
    try:
        return tuple(int(part) for part in str(version or "").split("."))
    except ValueError:
        return ()


def sidecar(path: Path) -> Path:
    return path.with_name(path.name + ".sha256")


def expected_digest(path: Path) -> str:
    try:
        text = sidecar(path).read_text(encoding="utf-8").split()
    except OSError:
        raise ReleaseError(f"{path.name} has no .sha256 beside it") from None
    if not text or not re.fullmatch(r"[0-9a-f]{64}", text[0]):
        raise ReleaseError(f"{sidecar(path).name} does not hold a SHA-256")
    return text[0]


def parse(data: bytes, sha256: str) -> dict[str, Any]:
    digest = hashlib.sha256(data).hexdigest()
    if digest != sha256:
        raise ReleaseError(f"SHA-256 mismatch: expected {sha256}, got {digest}")
    try:
        doc = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as err:
        raise ReleaseError(f"the release file is not JSON: {err}") from None
    if not isinstance(doc, dict) or doc.get("format") != FORMAT or doc.get("format_version") != FORMAT_VERSION:
        raise ReleaseError(f"not a {FORMAT} file of format version {FORMAT_VERSION}")
    if not version_key(doc.get("version")) or not isinstance(doc.get("comparisons"), list) or not isinstance(doc.get("products"), list):
        raise ReleaseError("the release file has no version, products or comparisons")
    return doc


def read(path: Path) -> tuple[dict[str, Any], str]:
    sha = expected_digest(path)
    if path.stat().st_size > MAX_BYTES:
        raise ReleaseError(f"{path.name} is larger than {MAX_BYTES} bytes")
    return parse(path.read_bytes(), sha), sha


def candidates() -> list[tuple[tuple, str, Path]]:
    found = []
    for source, folder in (("bundled", bundled_dir()), ("cache", cache_dir())):
        if not folder.is_dir():
            continue
        for path in folder.glob("formai-parity-*.json"):
            match = FILE_NAME.match(path.name)
            if match and sidecar(path).is_file():
                found.append((version_key(match.group(1)), source, path))
    return sorted(found, key=lambda item: (item[0], item[1] == "cache"), reverse=True)


def current(db: Session) -> ParityRelease | None:
    return db.get(ParityRelease, 1)


def canon(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(text or "").lower())


def lane_kind(c: dict[str, Any], lane: str) -> str:
    if lane == c["product"]:
        return "form"
    if lane == c.get("baseline"):
        return "baseline"
    if lane in (c.get("rivals") or []):
        return "rival"
    return "reference"


def in_force(r: dict[str, Any]) -> bool:
    section = r.get("section") or "parity"
    return not r.get("retired_in") and (section == "beyond" or (section == "parity" and r.get("scored") is not False))


def lane_score(rows: list[dict[str, Any]], lane: str, section: str = "parity") -> dict[str, Any]:
    full = partial = none = untested = starred = total = 0
    pts = 0.0
    for r in rows:
        if r.get("section") != section or r.get("retired_in") or (section != "beyond" and not r.get("scored", True)):
            continue
        total += 1
        cell = (r.get("grades") or {}).get(lane)
        if cell is None:
            continue
        grade = cell.get("grade")
        if grade in POINTS:
            starred += bool(cell.get("starred"))
            pts += POINTS[grade] * (STARRED_SHARE if cell.get("starred") else 1.0)
        if grade == "full":
            full += 1
        elif grade == "partial":
            partial += 1
        elif grade == "none":
            none += 1
        else:
            untested += 1
    n = full + partial + none
    read = full * POINTS["full"] + partial * POINTS["partial"]
    return {"pts": pts, "n": n, "full": full, "partial": partial, "none": none, "untested": untested,
            "pct": round(pts / n * 100, 1) if n else None, "pct_read": round(read / n * 100, 1) if n else None,
            "starred": starred, "total": total, "coverage": round(n / total * 100, 1) if total else None}


def beyond_score(rows: list[dict[str, Any]], lane: str) -> dict[str, Any]:
    s = lane_score(rows, lane, "beyond")
    return {**s, "rows": s["full"] + s["partial"]}


def fit(score: dict[str, Any] | None) -> bool:
    if not score or not score.get("n"):
        return False
    return (100.0 if "coverage" not in score else score["coverage"] or 0.0) >= RANK_COVERAGE


def place(shares: dict[str, dict]) -> dict[str, dict]:
    ranked = {lane: s["pct"] for lane, s in shares.items() if fit(s)}
    return {lane: {"rank": 1 + sum(pct > ranked[lane] for pct in ranked.values()) if lane in ranked else None, "of": len(ranked),
                   "unranked": None if lane in ranked else "coverage" if s["total"] else "no rows"} for lane, s in shares.items()}


def scores(product: str, lanes: list[str], rivals: list[str], rows: list[dict[str, Any]]) -> dict[str, dict]:
    out = {lane: {"parity": lane_score(rows, lane), "reference": lane_score(rows, lane, "reference"), "beyond": beyond_score(rows, lane)}
           for lane in lanes}
    standing = [lane for lane in [product, *rivals] if lane in out]
    parity = place({lane: out[lane]["parity"] for lane in standing})
    beyond = place({lane: out[lane]["beyond"] for lane in standing})
    for lane in standing:
        out[lane].update(parity[lane])
        out[lane]["beyond"].update(beyond[lane])
    return out


def best_ranked(form: str, rivals: list[str], every: dict[str, dict]) -> str | None:
    if not fit((every.get(form) or {}).get("parity")):
        return None
    ranked = [lane for lane in rivals if fit((every.get(lane) or {}).get("parity"))]
    return max(ranked, key=lambda lane: every[lane]["parity"]["pct"]) if ranked else None


def stars(rows: list[dict[str, Any]], lane: str, section: str = "parity") -> dict[str, int]:
    out = dict.fromkeys(POINTS, 0)
    for r in rows:
        if r.get("section") != section or r.get("retired_in") or (section != "beyond" and not r.get("scored", True)):
            continue
        cell = (r.get("grades") or {}).get(lane) or {}
        if cell.get("starred") and cell.get("grade") in out:
            out[cell["grade"]] += 1
    return out


def marks(cell: dict[str, Any], measure: bool) -> dict[str, Any]:
    bare = {k: v for k, v in cell.items() if k not in merge.MARKS}
    if cell.get("grade") not in POINTS:
        return bare
    count = int(cell.get("source_count") or 0)
    return {**bare, "source_count": count, "starred": count < SOURCES_NEEDED and not measure}


def differs(expected: Any, got: Any) -> bool:
    if isinstance(expected, dict) and isinstance(got, dict):
        return any(got.get(k) != v for k, v in expected.items())
    return expected != got


def mismatches(expected: dict[str, Any], got: dict[str, Any] | None) -> list[str]:
    fields = ("parity", "reference", "beyond", *(("rank", "of", "unranked") if "unranked" in expected else ()))
    return [f for f in fields if differs(expected.get(f), (got or {}).get(f))]


def section_rows(rows: list[dict[str, Any]], section: str) -> int:
    return sum(1 for r in rows if r.get("section") == section and not r.get("retired_in") and (section == "beyond" or r.get("scored", True)))


def baseline_lane(head: dict[str, Any], rows: list[dict[str, Any]], names: dict[str, str]) -> dict[str, Any] | None:
    baseline = head.get("baseline")
    if not baseline or head.get("rivals_only"):
        return None
    shipped = head.get("baseline_lane") if isinstance(head.get("baseline_lane"), dict) else {}
    out = {"product": baseline, "label": shipped.get("label") or head.get("baseline_label") or names.get(baseline) or baseline}
    extra = section_rows(rows, "beyond")
    if baseline in (head.get("lanes") or []):
        return {**out, "derived": False, "parity": lane_score(rows, baseline), "reference": lane_score(rows, baseline, "reference"),
                "beyond": {**beyond_score(rows, baseline), "n": extra}}
    n, refs = section_rows(rows, "parity"), section_rows(rows, "reference")
    return {**out, "derived": True,
            "parity": {"pts": float(n), "n": n, "full": n, "partial": 0, "none": 0, "untested": 0, "pct": 100.0 if n else None},
            "reference": {"pts": 0.0, "n": refs, "full": 0, "partial": 0, "none": refs, "untested": 0, "pct": 0.0 if refs else None},
            "beyond": {"rows": 0, "pts": 0.0, "untested": 0, "n": extra}}


def freshness(tested: dict[str, Any], lanes: list[str], today: date | None = None) -> dict[str, dict]:
    today = today or date.today()
    out = {}
    for lane in lanes:
        when = (tested.get(lane) or {}).get("date")
        try:
            days = (today - date.fromisoformat(str(when))).days if when else None
        except ValueError:
            days = None
        out[lane] = {"days": days, "stale": days is None or days > STALE_DAYS}
    return out


def row_values(r: dict[str, Any], position: int, cats: dict[str, int]) -> dict[str, Any]:
    section = r.get("section") or "parity"
    extra = {k: v for k, v in r.items() if k not in ROW_KEYS}
    return {"position": position, "cat": cats.get(r.get("category") or "", 0), "feature": r.get("feature") or "",
            "baseline_note": r.get("baseline_note") or "", "sources": list(r.get("sources") or []),
            "confidence": r.get("confidence") or "", "scored": bool(r.get("scored", True)), "beyond": section == "beyond",
            "dist": False, "added_in": r.get("added_in"), "grades": r.get("grades") or {}, "extra": extra, "section": section,
            "category": r.get("category") or "", "gap": r.get("gap"), "probe": r.get("probe"), "history": r.get("history") or [],
            "retired_in": r.get("retired_in")}


def rename_product(db: Session, old: str, new: str) -> None:
    before = db.get(Product, old)
    fields = {c.name: getattr(before, c.name) for c in Product.__table__.columns if c.name not in ("id", "legacy_id")}
    db.add(Product(id=new, legacy_id=None, **fields))
    db.flush()
    for table in Base.metadata.sorted_tables:
        for column in table.columns:
            points_here = any(fk.column.table is Product.__table__ for fk in column.foreign_keys)
            if points_here or (column.name == "product_id" and table is not Product.__table__):
                db.execute(update(table).where(column == old).values({column.name: new}))
    importer.retarget(db, f"product:{old}", f"product:{new}")
    legacy = before.legacy_id
    db.delete(before)
    db.flush()
    if legacy:
        db.get(Product, new).legacy_id = legacy
    db.flush()


def rename_ids(db: Session, doc: dict[str, Any]) -> None:
    for p in doc["products"]:
        for alias in p.get("aliases") or []:
            if alias != p["id"] and db.get(Product, alias) is not None and db.get(Product, p["id"]) is None:
                rename_product(db, alias, p["id"])
    for c in doc["comparisons"]:
        for r in c["rows"]:
            old = r.get("legacy_id")
            if old and old != r["id"] and db.get(Row, r["id"]) is None:
                mine = db.get(Row, old)
                if mine is not None:
                    importer.rekey_row(db, mine, r["id"])


def lane_map(old_lanes: list[dict[str, Any]], c: dict[str, Any], names: dict[str, str]) -> dict[str, str]:
    new = c["lanes"]
    by_name = {canon(names.get(lane, lane)): lane for lane in new} | {canon(lane): lane for lane in new}
    out = {}
    for lane in old_lanes:
        key = str(lane.get("key") or "")
        if not key or key in new:
            continue
        target = c["product"] if lane.get("kind") == "form" else by_name.get(canon(lane.get("name") or ""))
        if target and target not in out.values():
            out[key] = target
    return out


def rekey_grades(value: Any, mapping: dict[str, str]) -> Any:
    if not isinstance(value, dict):
        return value
    out = {}
    for k, v in value.items():
        lane = k.removeprefix("grades.")
        out[f"grades.{mapping[lane]}" if k.startswith("grades.") and lane in mapping else k] = v
    return out


def rekey_lanes(db: Session, comp: Comparison, mapping: dict[str, str]) -> None:
    if not mapping:
        return
    ids = select(Row.id).where(Row.comparison_id == comp.id)
    for row in db.scalars(select(Row).where(Row.comparison_id == comp.id)):
        row.grades = {mapping.get(k, k): v for k, v in (row.grades or {}).items()}
    for snap in db.scalars(select(ShippedRow).where(ShippedRow.row_id.in_(ids))):
        snap.fields = rekey_grades(snap.fields, mapping)
    for rev in db.scalars(select(RowRevision).where(RowRevision.row_id.in_(ids))):
        rev.before = rekey_grades(rev.before, mapping)
        rev.after = rekey_grades(rev.after, mapping)
    for q in db.scalars(select(RowConflict).where(RowConflict.row_id.in_(ids))):
        lane = q.field.removeprefix("grades.")
        if q.field.startswith("grades.") and lane in mapping:
            q.field = f"grades.{mapping[lane]}"
    for pr in db.scalars(select(GradeProposal).where(GradeProposal.row_id.in_(ids))):
        pr.lane = mapping.get(pr.lane, pr.lane)
    db.flush()


def header(c: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in c.items() if k not in ("rows", "scores", "sources")}


def upsert_product(db: Session, p: dict[str, Any], sort: int, graded: str | None = None) -> None:
    family = p.get("family") or {}
    latest = p.get("latest") or {}
    known = family.get("released") or latest.get("version")
    values = {"name": p.get("name") or p["id"], "repository": p.get("repository") or "", "licence": p.get("licence") or "",
              "summary": p.get("note") or "", "alt_of": family.get("replaces") or "",
              "release_version": graded if versions.behind(known, graded) else known, "release_date": latest.get("date"),
              "release_url": latest.get("url")}
    existing = db.get(Product, p["id"])
    if existing is None:
        db.add(Product(id=p["id"], ranker_group="active", status="available", sort=sort, kind="", **values))
    else:
        for k, v in values.items():
            if v not in (None, "") or k in ("release_date", "release_url"):
                setattr(existing, k, v)


def upsert_comparison(db: Session, doc: dict[str, Any], c: dict[str, Any], names: dict[str, str], counts: dict[str, int]) -> None:
    pid = c["product"]
    version = doc["version"]
    cats = {str(cat.get("id")): i for i, cat in enumerate(c.get("categories") or [])}
    lanes = [{"key": lane, "name": names.get(lane, lane), "kind": lane_kind(c, lane)} for lane in c["lanes"]]
    baseline = c.get("baseline")
    fields = {"title": f"{names.get(pid, pid)} parity", "h1": (c.get("headline") or "")[:300], "revision": version,
              "tested_version": (c.get("tested", {}).get(pid) or {}).get("version"), "lanes": lanes,
              "categories": c.get("categories") or [], "sections": [], "refs": [], "legacy": {},
              "score_check": {"scores": c.get("scores") or {}}, "baseline_name": names.get(baseline, baseline) if baseline else (c.get("baseline_label") or ""),
              "baseline_note": (c.get("baseline_note") or "")[:300], "baseline_extra": list(c.get("also_replaces") or []),
              "release": header(c), "release_version": version}
    comp = db.scalar(select(Comparison).where(Comparison.product_id == pid))
    if comp is None:
        comp = Comparison(product_id=pid, **fields)
        db.add(comp)
        db.flush()
    else:
        rekey_lanes(db, comp, lane_map(comp.lanes or [], c, names))
        for k, v in fields.items():
            setattr(comp, k, v)
    counts["comparisons"] += 1
    db.execute(delete(Source).where(Source.comparison_id == comp.id))
    seen = set()
    for s in c.get("sources") or []:
        tag = str(s.get("id") or "")
        if not tag or tag in seen:
            continue
        seen.add(tag)
        db.add(Source(comparison_id=comp.id, tag=tag, title=s.get("title") or "", publisher=s.get("publisher") or "",
                      date_read=s.get("date_read") or "", url=s.get("url") or "", kind=s.get("kind") or "", note=s.get("note") or ""))
        counts["sources"] += 1
    rows = {r.id: r for r in db.scalars(select(Row).where(Row.comparison_id == comp.id))}
    local = importer.local_row_ids(db, comp.id)
    moved = {}
    for r in c["rows"]:
        mine = rows.get(r["id"])
        if mine is not None and r["id"] in local and mine.feature != r.get("feature"):
            moved[r["id"]] = importer.rekey_row(db, mine, importer.next_local_row_id(db, pid))
    old = {rid: row for rid, row in rows.items() if rid not in moved} | {row.id: row for row in moved.values()}
    local = local | {row.id for row in moved.values()}
    known = merge.Known(db, comp.id)
    keep = {r["id"] for r in c["rows"]}
    dropped = {rid for rid, row in old.items() if rid not in keep and rid not in local and (known.kept_dropped(rid) or known.edited(row))}
    local = local | dropped
    shipped = {r["id"]: row_values(r, i, cats) for i, r in enumerate(c["rows"], 1)}
    for rid, values in shipped.items():
        if rid in old:
            for k, v in merge.reconcile(db, known, old[rid], values, version).items():
                setattr(old[rid], k, v)
        else:
            db.add(Row(id=rid, comparison_id=comp.id, product_id=pid, **values))
        counts["rows"] += 1
    db.flush()
    for rid, values in shipped.items():
        merge.remember(db, known, rid, values, version)
    for rid in sorted(dropped):
        merge.ask_dropped(db, known, old[rid], version)
    held = {rid for rid in old if rid not in keep and rid not in local and importer.has_community(db, rid)}
    for rid in held:
        old[rid].retired_in = old[rid].retired_in or version
    kept = sorted((row for rid, row in old.items() if rid not in keep and (rid in local or rid in held)), key=lambda row: (row.position, row.id))
    for i, row in enumerate(kept, 1):
        row.position = len(c["rows"]) + i
    for rid, row in old.items():
        if rid not in keep and rid not in local and rid not in held:
            db.delete(row)


def load(db: Session, doc: dict[str, Any], sha256: str, source: str, path: Path) -> dict[str, int]:
    counts = {"products": 0, "comparisons": 0, "rows": 0, "sources": 0}
    names = {p["id"]: p.get("name") or p["id"] for p in doc["products"]}
    forms = [p for p in doc["products"] if p.get("kind") == "form"]
    rename_ids(db, doc)
    db.flush()
    graded = {c["product"]: ((c.get("tested") or {}).get(c["product"]) or {}).get("version") for c in doc["comparisons"]}
    for i, p in enumerate(forms, 1):
        upsert_product(db, p, 10 * i, graded.get(p["id"]))
        counts["products"] += 1
    db.flush()
    with db.no_autoflush:
        for c in doc["comparisons"]:
            if db.get(Product, c["product"]) is None:
                continue
            upsert_comparison(db, doc, c, names, counts)
            db.flush()
    rel = current(db)
    if rel is None:
        rel = ParityRelease(id=1)
        db.add(rel)
    rel.version = doc["version"]
    rel.released = str(doc.get("released") or "")
    rel.methodology_version = str(doc.get("methodology_version") or "")
    rel.source = source
    rel.sha256 = sha256
    rel.path = str(path)
    rel.counts = {"comparisons": len(doc["comparisons"]), "rows": sum(1 for c in doc["comparisons"] for r in c["rows"] if not r.get("retired_in")),
                  "products": len(doc["products"])}
    rel.products = doc["products"]
    rel.loaded_at = now()
    if rel.newest_version and version_key(rel.newest_version) <= version_key(rel.version):
        rel.newest_version = rel.version
    db.flush()
    return counts


def status(db: Session, error: str | None = None) -> dict[str, Any]:
    rel = current(db)
    out: dict[str, Any] = {"version": None, "released": None, "methodology_version": None, "source": None, "sha256": None,
                           "loaded_at": None, "counts": {"comparisons": 0, "rows": 0, "products": 0}, "newest": None,
                           "versions_read_at": None}
    if rel is not None:
        out.update(version=rel.version, released=rel.released, methodology_version=rel.methodology_version, source=rel.source,
                   sha256=rel.sha256, loaded_at=iso(rel.loaded_at), counts=rel.counts or out["counts"],
                   newest={"version": rel.newest_version, "checked_at": iso(rel.newest_checked_at)} if rel.newest_checked_at else None,
                   versions_read_at=(rel.family or {}).get("read_at"))
    if error:
        out["error"] = error
    return out


def boot(db: Session) -> dict[str, Any] | None:
    rel = current(db)
    for key, source, path in candidates():
        if rel is not None and rel.version and version_key(rel.version) > key:
            return None
        try:
            if rel is not None and version_key(rel.version) == key and rel.sha256 == expected_digest(path):
                return None
            doc, sha = read(path)
        except (OSError, ReleaseError) as err:
            log.warning("skipped parity release %s: %s", path, err)
            if source == "cache" and isinstance(err, ReleaseError):
                drop(path)
            continue
        try:
            with db.begin_nested():
                counts = load(db, doc, sha, source, path)
        except (SQLAlchemyError, KeyError, TypeError, ValueError, AttributeError) as err:
            log.warning("parity release %s did not load: %s", path, err)
            if source == "cache":
                drop(path)
            rel = current(db)
            continue
        log.info("loaded parity release %s (%s): %s", doc["version"], source, counts)
        return counts
    return None


def drop(path: Path) -> None:
    for item in (path, sidecar(path)):
        try:
            item.unlink(missing_ok=True)
        except OSError:
            pass


def fetch(url: str, limit: int) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": f"FormBench/{VERSION}", "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ReleaseError(f"{url} answered more than {limit} bytes")
    return data


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        temp.write_bytes(data)
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def newest() -> tuple[str, Any]:
    url = config.PARITY_LATEST_URL
    try:
        return url, json.loads(fetch(url, 64 * 1024).decode("utf-8"))
    except (OSError, ValueError, ReleaseError):
        if not config.PARITY_FALLBACK_URL or config.PARITY_FALLBACK_URL == url:
            raise
        try:
            return config.PARITY_FALLBACK_URL, json.loads(fetch(config.PARITY_FALLBACK_URL, 64 * 1024).decode("utf-8"))
        except (OSError, ValueError, ReleaseError):
            pass
        raise


def refresh(db: Session) -> dict[str, Any]:
    try:
        url, latest = newest()
        if not isinstance(latest, dict):
            raise ReleaseError("latest.json is not an object")
        version, name, sha = str(latest.get("version") or ""), str(latest.get("file") or ""), str(latest.get("sha256") or "")
        match = FILE_NAME.match(name)
        if not version_key(version) or not match or match.group(1) != version or not re.fullmatch(r"[0-9a-f]{64}", sha):
            raise ReleaseError("latest.json does not name a release file with its version and SHA-256")
        rel = current(db)
        if rel is None:
            rel = ParityRelease(id=1)
            db.add(rel)
        rel.newest_version = version
        rel.newest_checked_at = now()
        db.flush()
        if rel.version and version_key(version) <= version_key(rel.version):
            return status(db)
        target = cache_dir() / name
        if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == sha:
            data = target.read_bytes()
        else:
            data = fetch(url.rsplit("/", 1)[0] + "/" + name, MAX_BYTES)
        doc = parse(data, sha)
        if doc["version"] != version:
            raise ReleaseError(f"the file holds version {doc['version']}, not {version}")
        with db.begin_nested():
            load(db, doc, sha, "download", target)
            write_atomic(target, data)
            write_atomic(sidecar(target), f"{sha}  {name}\n".encode())
        return status(db)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, urllib.error.URLError, SQLAlchemyError, ReleaseError) as err:
        return status(db, f"{type(err).__name__}: {err}" if not isinstance(err, ReleaseError) else str(err))


def products(db: Session) -> list[dict[str, Any]]:
    rel = current(db)
    return list(rel.products or []) if rel is not None else []


def row_doc(row: Row, comp: Comparison) -> dict[str, Any]:
    cats = comp.categories or []
    category = row.category
    if not category and 0 <= row.cat < len(cats) and isinstance(cats[row.cat], dict):
        category = str(cats[row.cat].get("id") or cats[row.cat].get("short") or cats[row.cat].get("name") or "")
    out: dict[str, Any] = {"id": row.id, "section": row.section or "parity", "category": category, "feature": row.feature}
    if row.baseline_note:
        out["baseline_note"] = row.baseline_note
    out.update(scored=row.scored, grades=row.grades or {}, sources=list(row.sources or []), gap=row.gap, probe=row.probe,
               history=list(row.history or []), added_in=row.added_in)
    if row.retired_in:
        out["retired_in"] = row.retired_in
    if row.confidence:
        out["confidence"] = row.confidence
    out.update({k: v for k, v in (row.extra or {}).items() if k not in out})
    return out


def head_of(comp: Comparison) -> dict[str, Any]:
    if comp.release:
        return dict(comp.release)
    lanes = [str(lane.get("key")) for lane in comp.lanes or [] if isinstance(lane, dict) and lane.get("key")]
    form = next((str(lane["key"]) for lane in comp.lanes or [] if isinstance(lane, dict) and lane.get("kind") == "form"),
                lanes[0] if lanes else comp.product_id)
    kinds = {str(lane.get("key")): lane.get("kind") for lane in comp.lanes or [] if isinstance(lane, dict)}
    return {"product": comp.product_id, "status": "local", "rivals_only": False, "baseline": None,
            "baseline_label": comp.baseline_name, "baseline_note": comp.baseline_note, "also_replaces": list(comp.baseline_extra or []),
            "rivals": [k for k in lanes if kinds.get(k) == "rival"], "references": [k for k in lanes if kinds.get(k) == "reference"],
            "lanes": [form, *[k for k in lanes if k != form]], "tested": {}, "headline": comp.h1, "categories": comp.categories or [],
            "form_lane": form}


def form_of(head: dict[str, Any]) -> str:
    return str(head.get("form_lane") or head["product"])


def comparison_doc(db: Session, comp: Comparison, rows: list[Row]) -> dict[str, Any]:
    head = head_of(comp)
    form = form_of(head)
    head.pop("form_lane", None)
    docs = [row_doc(r, comp) for r in rows]
    sources = [{"id": s.tag, "kind": s.kind, "publisher": s.publisher, "title": s.title, "url": s.url, "date_read": s.date_read,
                "note": s.note} for s in db.scalars(select(Source).where(Source.comparison_id == comp.id).order_by(Source.id))]
    head.update(rows=docs, sources=sources, scores=scores(form, head.get("lanes") or [], head.get("rivals") or [], docs))
    return head


def lane_names(db: Session, comp: Comparison, head: dict[str, Any]) -> dict[str, str]:
    names = {str(lane.get("key")): str(lane.get("name") or lane.get("key")) for lane in comp.lanes or [] if isinstance(lane, dict)}
    by_id = {p["id"]: p.get("name") or p["id"] for p in products(db)}
    return {key: by_id.get(key, names.get(key, key)) for key in [*(head.get("lanes") or []), *(head.get("also_replaces") or [])]}


def beyond_brief(s: dict[str, Any]) -> dict[str, Any]:
    return {k: s.get(k) for k in ("pct", "pct_read", "rows", "full", "partial", "none", "n", "total", "coverage", "starred", "rank", "of", "unranked")}


def board_item(comp: Comparison, rows: list[Row], by_id: dict[str, dict[str, Any]],
               now_at: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    head = head_of(comp)
    pid = comp.product_id
    form = form_of(head)
    docs = [{"section": r.section or "parity", "retired_in": r.retired_in, "scored": r.scored, "grades": r.grades or {}} for r in rows]
    every = scores(form, head.get("lanes") or [], head.get("rivals") or [], docs)
    mine = every.get(form) or {}
    record = by_id.get(pid) or {}
    baseline = head.get("baseline")
    fresh = freshness(head.get("tested") or {}, [form]).get(form) or {"days": None, "stale": True}
    parity = mine.get("parity") or {}
    lane = baseline_lane(head, docs, {baseline: (by_id.get(baseline) or {}).get("name") or ""} if baseline else {})
    beyond = mine.get("beyond") or {}
    best = best_ranked(form, head.get("rivals") or [], every)
    return {"product": pid, "name": record.get("name") or pid, "wave": (record.get("family") or {}).get("wave"),
            "status": head.get("status"), "rivals_only": bool(head.get("rivals_only")),
            "baseline": {"id": baseline, "name": lane["label"] if lane else baseline, "derived": lane["derived"] if lane else False,
                         "parity": lane["parity"]["pct"] if lane else None} if baseline else None,
            "best_rival": {"product": best, "name": (by_id.get(best) or {}).get("name") or best, "parity": every[best]["parity"]["pct"],
                           "read": every[best]["parity"]["pct_read"]} if best else None,
            "grades": {g: parity.get(g, 0) for g in ("full", "partial", "none", "untested")},
            "missing": parity.get("none", 0) + parity.get("partial", 0),
            "graded": versions.standing((head.get("tested") or {}).get(form), (now_at or {}).get(pid)),
            "parity": parity.get("pct"), "reference": (mine.get("reference") or {}).get("pct"), "rank": mine.get("rank"),
            "of": mine.get("of"), "unranked": mine.get("unranked"), "read": parity.get("pct_read"), "starred": parity.get("starred", 0),
            "stars": stars(docs, form), "n": parity.get("n", 0), "total": parity.get("total", 0), "coverage": parity.get("coverage"),
            "beyond": beyond.get("rows", 0), "beyond_score": beyond_brief(beyond), "untested": parity.get("untested", 0),
            "rows": sum(1 for r in rows if not r.retired_in), "freshness_days": fresh["days"], "stale": fresh["stale"]}


def board(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(items, key=standing_order)


def standing_order(d: dict[str, Any]) -> tuple:
    return (bool(d.get("unranked")), -((d.get("coverage") if d.get("unranked") else d["parity"]) or 0.0), d["name"].lower())
