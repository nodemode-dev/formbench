from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import now
from app.models.parity import POINTS, Comparison, Product, Row, RowRevision
from app.models.report import Report
from app.parity import importer, release
from app.models.social import Vote
from app.models.testing import OBSERVED_POINTS, Result, RowVerification

SORTS = ("official", "beyond", "community", "satisfaction", "momentum", "bugs")
GRADE_FOR = {"works": "full", "partial": "partial", "broken": "none", "missing": "none"}
OPEN_BUGS = ("open", "triaged", "verified", "in_progress")
PRIOR_MEAN = 3.5
PRIOR_WEIGHT = 5
MOMENTUM_DAYS = 30


def form_key(comparison: Comparison | None) -> str:
    lanes = comparison.lanes if comparison is not None else None
    for lane in lanes or []:
        if isinstance(lane, dict) and lane.get("kind") == "form" and lane.get("key"):
            return str(lane["key"])
    return "m"


def cell_grade(cell: Any) -> str:
    if isinstance(cell, dict):
        value = cell.get("grade")
        return value if isinstance(value, str) else ""
    return cell if isinstance(cell, str) else ""


def grade_of(row: Row, key: str) -> str:
    return cell_grade((row.grades or {}).get(key))


def starred(row: Row, key: str) -> bool:
    cell = (row.grades or {}).get(key)
    return isinstance(cell, dict) and bool(cell.get("starred"))


def comparison_of(db: Session, product_id: str) -> Comparison | None:
    return db.scalars(select(Comparison).where(Comparison.product_id == product_id)).one_or_none()


def categories(comparison: Comparison | None) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for item in (comparison.categories if comparison is not None else None) or []:
        if isinstance(item, dict):
            name = str(item.get("name") or item.get("title") or item.get("short") or "")
            out.append({"id": str(item.get("id") or len(out)), "name": name, "short": str(item.get("short") or name)})
        elif isinstance(item, str):
            out.append({"id": str(len(out)), "name": item, "short": item})
    return out


def counted(row: Row) -> bool:
    return bool(row.scored) and (row.section or "parity") == "parity" and not row.retired_in


def in_force(row: Row) -> bool:
    return release.in_force({"section": row.section, "retired_in": row.retired_in, "scored": row.scored})


def lane_score(rows: list[Row], key: str, released: bool = True) -> dict[str, Any]:
    if released:
        docs = [{"section": row.section or "parity", "retired_in": row.retired_in, "scored": row.scored, "grades": row.grades or {}} for row in rows]
        return {**release.lane_score(docs, key), "stars": release.stars(docs, key)}
    return importer.lane_score([{"scored": row.scored, "grades": row.grades or {}} for row in rows], key)


def best_rival(comparison: Comparison, rows: list[Row]) -> dict[str, Any] | None:
    best: dict[str, Any] | None = None
    if not release.fit(lane_score(rows, form_key(comparison), bool(comparison.release))):
        return None
    for lane in comparison.lanes or []:
        if not isinstance(lane, dict) or lane.get("kind") != "rival" or not lane.get("key"):
            continue
        score = lane_score(rows, str(lane["key"]), bool(comparison.release))
        if not release.fit(score):
            continue
        found = {"name": str(lane.get("name") or lane["key"]), "pct": score["pct"], "pts": score["pts"], "n": score["n"]}
        if best is None or (found["pct"], found["pts"]) > (best["pct"], best["pts"]):
            best = found
    return best


def product_dto(product: Product, comparison: Comparison | None, rows: list[Row]) -> dict[str, Any]:
    release = None
    if product.release_version:
        release = {"version": product.release_version, "date": product.release_date, "url": product.release_url}
    return {
        "id": product.id, "name": product.name, "kind": product.kind, "summary": product.summary, "alt_of": product.alt_of,
        "group": product.ranker_group, "status": product.status, "repository": product.repository, "hue": product.hue,
        "sort": product.sort, "release": release, "commits": product.commits, "has_comparison": comparison is not None,
        "official": lane_score(rows, form_key(comparison), bool(comparison.release)) if comparison is not None else None,
        "baseline": (comparison.baseline_name or None) if comparison is not None else None,
        "best_rival": best_rival(comparison, rows) if comparison is not None else None,
        "needs_reverify": bool(comparison.needs_reverify) if comparison is not None else False,
    }


def verifications_for(db: Session, product_id: str, release: str | None) -> dict[str, RowVerification]:
    if not release:
        return {}
    found = db.scalars(select(RowVerification).where(RowVerification.product_id == product_id, RowVerification.release == release)).all()
    return {item.row_id: item for item in found}


def community(rows: list[Row], verified: dict[str, RowVerification]) -> dict[str, Any]:
    scored = [row for row in rows if counted(row)]
    pts = 0.0
    count = 0
    reviewed = 0
    for row in scored:
        item = verified.get(row.id)
        if item is None or item.observed not in OBSERVED_POINTS:
            continue
        count += 1
        reviewed += item.via == "review"
        pts += OBSERVED_POINTS[item.observed]
    n = len(scored)
    return {"pct": round(pts / count * 100, 1) if count else None, "pts": pts, "agreed_rows": count, "verified_rows": reviewed, "scored_rows": n,
            "coverage_pct": round(count / n * 100, 1) if n else 0.0}


def satisfaction(count: int, total: float) -> dict[str, Any]:
    if not count:
        return {"avg": None, "count": 0, "bayes": None}
    return {"avg": round(total / count, 2), "count": count,
            "bayes": round((PRIOR_MEAN * PRIOR_WEIGHT + total) / (PRIOR_WEIGHT + count), 2)}


def revision_grade(snapshot: Any, key: str) -> str:
    if not isinstance(snapshot, dict):
        return ""
    grades = snapshot.get("grades")
    if isinstance(grades, dict) and key in grades:
        return cell_grade(grades.get(key))
    if "grade" in snapshot and snapshot.get("lane", key) == key:
        return cell_grade(snapshot.get("grade"))
    return cell_grade(snapshot.get(key))


def _ratings(db: Session, ids: list[str]) -> dict[str, tuple[int, float]]:
    targets = [f"product:{pid}" for pid in ids]
    if not targets:
        return {}
    query = (select(Vote.target, func.count(Vote.id), func.sum(Vote.value))
             .where(Vote.dimension == "rating", Vote.value >= 1, Vote.value <= 5, Vote.target.in_(targets)).group_by(Vote.target))
    return {target.split(":", 1)[1]: (int(count), float(total or 0)) for target, count, total in db.execute(query).all()}


def _bugs(db: Session, ids: list[str]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {pid: {"open": 0, "verified": 0} for pid in ids}
    query = (select(Report.product_id, Report.status, func.count(Report.id))
             .where(Report.kind == "bug", Report.hidden.is_(False), Report.product_id.in_(ids)).group_by(Report.product_id, Report.status))
    for pid, status, count in db.execute(query).all():
        if pid not in out:
            continue
        if status in OPEN_BUGS:
            out[pid]["open"] += int(count)
        if status == "verified":
            out[pid]["verified"] += int(count)
    return out


def _momentum(db: Session, comparisons: dict[str, Comparison], ids: list[str]) -> dict[str, dict[str, int]]:
    out = {pid: {"improved": 0, "regressed": 0, "days": MOMENTUM_DAYS} for pid in ids}
    since = now() - timedelta(days=MOMENTUM_DAYS)
    query = (select(RowRevision, Row.product_id).join(Row, Row.id == RowRevision.row_id)
             .where(RowRevision.at >= since, Row.product_id.in_(ids)))
    for revision, pid in db.execute(query).all():
        key = form_key(comparisons.get(pid))
        before = revision_grade(revision.before, key)
        after = revision_grade(revision.after, key)
        if before not in POINTS or after not in POINTS or before == after:
            continue
        out[pid]["improved" if POINTS[after] > POINTS[before] else "regressed"] += 1
    return out


def _num(value: Any) -> float:
    return -1.0 if value is None else float(value)


def sort_key(item: dict[str, Any], by: str) -> tuple:
    official = item["official"] or {}
    off = (release.fit(official), _num(official.get("pct")) if release.fit(official) else _num(official.get("coverage")))
    com = item["community"]
    sat = item["satisfaction"]
    bugs = item["bugs"]
    mom = item["momentum"]
    if by == "beyond":
        extra = item["beyond"] or {}
        on = extra.get("rank") is not None
        return (on, _num(extra.get("pct")) if on else _num(extra.get("coverage")), _num(extra.get("n")) if on else 0.0)
    if by == "community":
        return (_num(com["pct"]), com["coverage_pct"], com["agreed_rows"], off)
    if by == "satisfaction":
        return (_num(sat["bayes"]), sat["count"], _num(sat["avg"]), off)
    if by == "momentum":
        return (mom["improved"] - mom["regressed"], mom["improved"], -mom["regressed"], off)
    if by == "bugs":
        return (bugs["open"], bugs["verified"], off)
    return (off, _num(official.get("pts")), _num(com["pct"]))


def measured(item: dict[str, Any], by: str) -> bool:
    if by == "official":
        return release.fit(item["official"])
    if by == "beyond":
        return (item["beyond"] or {}).get("rank") is not None
    if by == "community":
        return item["community"]["pct"] is not None
    if by == "satisfaction":
        return item["satisfaction"]["avg"] is not None
    if by == "momentum":
        return bool(item["momentum"]["improved"] or item["momentum"]["regressed"])
    return bool(item["bugs"]["open"])


def beyond_of(comparison: Comparison, rows: list[Row]) -> dict[str, Any] | None:
    if not comparison.release:
        return None
    head = release.head_of(comparison)
    docs = [{"section": row.section or "parity", "retired_in": row.retired_in, "scored": row.scored, "grades": row.grades or {}} for row in rows]
    form = release.form_of(head)
    every = release.scores(form, head.get("lanes") or [], head.get("rivals") or [], docs)
    return {**release.beyond_brief((every.get(form) or {}).get("beyond") or {}), "stars": release.stars(docs, form, "beyond")}


def rankings(db: Session, by: str) -> list[dict[str, Any]]:
    comparisons = {c.product_id: c for c in db.scalars(select(Comparison)).all()}
    products = [p for p in db.scalars(select(Product)).all() if p.id in comparisons]
    ids = [p.id for p in products]
    rows: dict[str, list[Row]] = defaultdict(list)
    for row in db.scalars(select(Row).where(Row.product_id.in_(ids))).all():
        rows[row.product_id].append(row)
    current = {p.id: p.release_version for p in products}
    verified: dict[str, dict[str, RowVerification]] = defaultdict(dict)
    for item in db.scalars(select(RowVerification).where(RowVerification.product_id.in_(ids))).all():
        if current.get(item.product_id) and item.release == current[item.product_id]:
            verified[item.product_id][item.row_id] = item
    ratings = _ratings(db, ids)
    bugs = _bugs(db, ids)
    momentum = _momentum(db, comparisons, ids)
    items: list[dict[str, Any]] = []
    for product in products:
        product_rows = rows.get(product.id, [])
        dto = product_dto(product, comparisons[product.id], product_rows)
        count, total = ratings.get(product.id, (0, 0.0))
        items.append({"rank": 0, "product": dto, "official": dto["official"], "beyond": beyond_of(comparisons[product.id], product_rows), "community": community(product_rows, verified.get(product.id, {})),
                      "satisfaction": satisfaction(count, total), "bugs": bugs[product.id], "momentum": momentum[product.id]})
    items.sort(key=lambda i: (i["product"]["name"].casefold(), i["product"]["id"]))
    items.sort(key=lambda i: sort_key(i, by), reverse=True)
    previous: tuple | None = None
    place = 0
    for index, item in enumerate(items):
        key = sort_key(item, by)
        item["rank"] = place if key == previous else index + 1
        previous, place = key, item["rank"]
    for item in items:
        if not measured(item, by):
            item["rank"] = None
    return items


def _ranked_products(db: Session, product: str | None) -> tuple[dict[str, Comparison], dict[str, Product]]:
    comparisons = {c.product_id: c for c in db.scalars(select(Comparison)).all()}
    query = select(Product).where(Product.id.in_(list(comparisons)))
    if product:
        query = query.where(Product.id == product)
    return comparisons, {p.id: p for p in db.scalars(query).all()}


def _people(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def gap_rows(db: Session, product: str | None, limit: int) -> list[dict[str, Any]]:
    comparisons, products = _ranked_products(db, product)
    if not products:
        return []
    candidates: list[tuple[Row, str]] = []
    for row in db.scalars(select(Row).where(Row.product_id.in_(list(products)), Row.retired_in.is_(None))).all():
        if not in_force(row):
            continue
        grade = grade_of(row, form_key(comparisons.get(row.product_id)))
        if grade in ("none", "partial"):
            candidates.append((row, grade))
    query = (select(Vote.target, func.count(Vote.id)).where(Vote.dimension == "matters", Vote.value > 0, Vote.target.like("row:%"))
             .group_by(Vote.target))
    matters = {target[4:]: int(count) for target, count in db.execute(query).all()}

    def order(pair: tuple[Row, str]) -> tuple:
        row = pair[0]
        owner = products[row.product_id]
        return (-matters.get(row.id, 0), owner.sort, owner.name.casefold(), row.position, row.id)

    candidates.sort(key=order)
    out = []
    for row, grade in candidates[:limit]:
        votes = matters.get(row.id, 0)
        detail = f"{_people(votes, 'person says', 'people say')} it matters" if votes else "No one has said it matters yet"
        out.append({"row": row.id, "product": row.product_id, "feature": row.feature, "official": grade, "score": votes, "detail": detail})
    return out


def broken_rows(db: Session, product: str | None, limit: int) -> list[dict[str, Any]]:
    comparisons, products = _ranked_products(db, product)
    releases = {pid: p.release_version for pid, p in products.items() if p.release_version}
    if not releases:
        return []
    latest: dict[tuple[str, int], Result] = {}
    query = select(Result).where(Result.product_id.in_(list(releases)), Result.observed != "skip")
    for result in db.scalars(query).all():
        if result.release != releases.get(result.product_id):
            continue
        key = (result.row_id, result.account_id)
        held = latest.get(key)
        if held is None or (result.updated_at, result.id) > (held.updated_at, held.id):
            latest[key] = result
    broken: dict[str, set[int]] = defaultdict(set)
    for (row_id, account_id), result in latest.items():
        if result.observed == "broken":
            broken[row_id].add(account_id)
    if not broken:
        return []
    rows = {row.id: row for row in db.scalars(select(Row).where(Row.id.in_(list(broken)))).all() if in_force(row)}

    def order(row_id: str) -> tuple:
        row = rows[row_id]
        owner = products[row.product_id]
        return (-len(broken[row_id]), owner.sort, owner.name.casefold(), row.position, row.id)

    out = []
    for row_id in sorted((rid for rid in broken if rid in rows), key=order)[:limit]:
        row = rows[row_id]
        count = len(broken[row_id])
        out.append({"row": row.id, "product": row.product_id, "feature": row.feature,
                    "official": grade_of(row, form_key(comparisons.get(row.product_id))), "score": count,
                    "detail": f"{_people(count, 'tester', 'testers')} saw it broken on {releases[row.product_id]}"})
    return out
