from collections import Counter, defaultdict
from datetime import date
from pathlib import Path
from statistics import median
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.db import iso
from app.models.parity import Comparison, Product, Row, RowRevision
from app.models.testing import Result, TestSession
from app.parity import release, versions

GRADES = ("full", "partial", "none", "untested")
RANK = {"none": 0, "partial": 1, "full": 2}
LEVEL = {"untested": -1, **RANK}
TOTAL_KEYS = ("apps", "comparisons", "rows", "cells", "sources", "gaps", "probes", "products", *GRADES)
AGE_BUCKETS = ((7, "0-7"), (30, "8-30"), (90, "31-90"), (365, "91-365"))
TOP_PUBLISHERS = 30
OTHER = "Other"


def tally() -> dict[str, int]:
    return dict.fromkeys(GRADES, 0)


def grade_of(cell: Any) -> str:
    g = cell.get("grade") if isinstance(cell, dict) else None
    return g if g in RANK else "untested"


def day_of(value: Any) -> str | None:
    text = str(value or "")[:10]
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return None


def counted(r: dict[str, Any]) -> bool:
    return (r.get("section") or "parity") == "parity" and not r.get("retired_in") and r.get("scored", True)


def in_force(c: dict[str, Any]) -> list[dict[str, Any]]:
    return [r for r in c.get("rows") or [] if not r.get("retired_in")]


def form_lane(c: dict[str, Any]) -> str:
    return str(c.get("form_lane") or c["product"])


def scored(c: dict[str, Any]) -> dict[str, dict]:
    if isinstance(c.get("_scores"), dict):
        return c["_scores"]
    return release.scores(form_lane(c), c.get("lanes") or [], c.get("rivals") or [], c.get("rows") or [])


def wave_of(p: dict[str, Any]) -> str:
    return str((p.get("family") or {}).get("wave") or OTHER)


def best_rival(c: dict[str, Any], s: dict[str, dict], names: dict[str, str]) -> dict[str, Any] | None:
    lane = release.best_ranked(form_lane(c), c.get("rivals") or [], s)
    if lane is None:
        return None
    return {"product": lane, "name": names.get(lane, lane), "parity": s[lane]["parity"]["pct"], "read": s[lane]["parity"]["pct_read"]}


def replaced(c: dict[str, Any], s: dict[str, dict], names: dict[str, str]) -> dict[str, Any] | None:
    baseline = c.get("baseline")
    if not baseline or c.get("rivals_only"):
        return None
    derived = baseline not in (c.get("lanes") or [])
    pct = 100.0 if derived else ((s.get(baseline) or {}).get("parity") or {}).get("pct")
    return {"product": baseline, "name": names.get(baseline, baseline), "derived": derived, "parity": pct}


def app_stat(c: dict[str, Any], s: dict[str, dict], by_id: dict[str, dict], hues: dict[str, str | None],
             live: dict[str, dict[str, Any]]) -> dict[str, Any]:
    pid = c["product"]
    mine = s.get(form_lane(c)) or {}
    parity = mine.get("parity") or {}
    rows = in_force(c)
    checks = [r for r in rows if release.in_force(r)]
    record = by_id.get(pid) or {}
    names = {k: v.get("name") or k for k, v in by_id.items()}
    tested = [d for d in (day_of((v or {}).get("date")) for v in (c.get("tested") or {}).values()) if d]
    return {
        "product": pid, "name": record.get("name") or pid, "category": wave_of(record), "hue": hues.get(pid) or "",
        "status": str(c.get("status") or ""), "parity": parity.get("pct"), "rank": mine.get("rank"), "lanes": len(c.get("lanes") or []),
        "rows": len(rows), "reference": (mine.get("reference") or {}).get("pct"), "beyond": (mine.get("beyond") or {}).get("rows", 0),
        "of": mine.get("of"), "unranked": mine.get("unranked"), "read": parity.get("pct_read"), "starred": int(parity.get("starred", 0)),
        "stars": release.stars(rows, form_lane(c)), "n": int(parity.get("n", 0)), "total": int(parity.get("total", 0)),
        "coverage": parity.get("coverage"), "beyond_score": release.beyond_brief(mine.get("beyond") or {}),
        "grades": {g: int(parity.get(g, 0)) for g in GRADES}, "untested": int(parity.get("untested", 0)),
        "sources": len(c.get("sources") or []), "gaps": sum(1 for r in rows if r.get("gap")), "probes": sum(1 for r in checks if r.get("probe")),
        "checks": len(checks), "guided": sum(1 for r in checks if ((r.get("probe") or {}).get("guide") or {}).get("steps")),
        "tested_oldest": min(tested) if tested else None, "best_rival": best_rival(c, s, names),
        "missing": int(parity.get("none", 0)) + int(parity.get("partial", 0)),
        "instead_of": replaced(c, s, names),
        "graded": versions.standing((c.get("tested") or {}).get(form_lane(c)), live.get(pid)),
    }


def board_order(apps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(apps, key=release.standing_order)


def totals(comps: list[dict[str, Any]], products: list[dict[str, Any]], apps: list[dict[str, Any]]) -> dict[str, int]:
    out = {
        "apps": sum(1 for p in products if p.get("kind") == "form"), "comparisons": len(comps),
        "rows": sum(a["rows"] for a in apps), "cells": sum(len(r.get("grades") or {}) for c in comps for r in in_force(c)),
        "sources": sum(a["sources"] for a in apps), "gaps": sum(a["gaps"] for a in apps), "probes": sum(a["probes"] for a in apps),
        "products": len(products),
    }
    for g in GRADES:
        out[g] = sum(a["grades"][g] for a in apps)
    return out


def categories(apps: list[dict[str, Any]]) -> list[dict[str, Any]]:
    groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for a in apps:
        groups[a["category"]].append(a)
    out = []
    for name, members in groups.items():
        pcts = [a["parity"] for a in members if a["parity"] is not None and not a["unranked"]]
        out.append({"category": name, "apps": len(members), "ranked": len(pcts), "median_parity": round(median(pcts), 1) if pcts else None,
                    "grades": {g: sum(a["grades"][g] for a in members) for g in GRADES}})
    return sorted(out, key=lambda c: (-c["apps"], c["category"].lower()))


def change_day(days: dict[str, dict[str, int]], first: Counter[str], when: str | None, before: str, after: str) -> None:
    if not when or before == after:
        return
    if before == "untested":
        first[when] += 1
        return
    d = days.setdefault(when, {"count": 0, "up": 0, "down": 0})
    d["count"] += 1
    d["up" if LEVEL[after] > LEVEL[before] else "down"] += 1


def series(comps: list[dict[str, Any]], revisions: list[tuple[str | None, str, str]]) -> dict[str, list[dict[str, Any]]]:
    changes: dict[str, dict[str, int]] = {}
    first: Counter[str] = Counter()
    read: Counter[str] = Counter()
    tested: Counter[str] = Counter()
    for c in comps:
        for r in c.get("rows") or []:
            for h in r.get("history") or []:
                if isinstance(h, dict):
                    change_day(changes, first, day_of(h.get("date")), grade_of({"grade": h.get("from")}), grade_of({"grade": h.get("to")}))
        for s in c.get("sources") or []:
            d = day_of(s.get("date_read"))
            if d:
                read[d] += 1
        for v in (c.get("tested") or {}).values():
            d = day_of((v or {}).get("date"))
            if d:
                tested[d] += 1
    for when, before, after in revisions:
        change_day(changes, first, when, before, after)
    return {"grade_changes": [{"date": d, **changes[d]} for d in sorted(changes)],
            "first_grades": [{"date": d, "count": first[d]} for d in sorted(first)],
            "sources_read": [{"date": d, "count": read[d]} for d in sorted(read)],
            "lanes_tested": [{"date": d, "count": tested[d]} for d in sorted(tested)]}


def age_bucket(read: str | None, released: date | None) -> str:
    if read is None or released is None:
        return "unknown"
    days = (released - date.fromisoformat(read)).days
    return next((label for limit, label in AGE_BUCKETS if days <= limit), "366+")


def sources(comps: list[dict[str, Any]], released: str | None) -> dict[str, list[dict[str, Any]]]:
    kinds: Counter[str] = Counter()
    publishers: Counter[str] = Counter()
    ages: Counter[str] = Counter()
    when = date.fromisoformat(day_of(released)) if day_of(released) else None
    for c in comps:
        for s in c.get("sources") or []:
            kinds[str(s.get("kind") or "unknown")] += 1
            publishers[str(s.get("publisher") or "Unknown")] += 1
            ages[age_bucket(day_of(s.get("date_read")), when)] += 1
    top = publishers.most_common()
    by_publisher = [{"publisher": p, "count": n} for p, n in top[:TOP_PUBLISHERS]]
    rest = sum(n for _, n in top[TOP_PUBLISHERS:])
    if rest:
        by_publisher.append({"publisher": OTHER, "count": rest})
    order = [label for _, label in AGE_BUCKETS] + ["366+", "unknown"]
    return {"by_kind": [{"kind": k, "count": n} for k, n in kinds.most_common()], "by_publisher": by_publisher,
            "age_days": [{"bucket": b, "count": ages[b]} for b in order if ages[b]]}


def flows(comps: list[dict[str, Any]], apps: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    links: Counter[tuple[str, str]] = Counter()
    for c in comps:
        app = apps[c["product"]]
        rival = (app["best_rival"] or {}).get("product")
        lane = form_lane(c)
        for r in c.get("rows") or []:
            grades = r.get("grades") or {}
            if not counted(r) or lane not in grades:
                continue
            mine = f"form:{grade_of(grades[lane])}"
            links[(app["category"], mine)] += 1
            if rival:
                links[(mine, f"rival:{grade_of(grades.get(rival))}")] += 1
    return [{"from": a, "to": b, "value": n} for (a, b), n in sorted(links.items(), key=lambda item: (-item[1], item[0]))]


def rivals(comps: list[dict[str, Any]], scores: dict[str, dict], by_id: dict[str, dict]) -> list[dict[str, Any]]:
    stats: dict[str, dict[str, Any]] = {}

    def entry(lane: str) -> dict[str, Any]:
        record = by_id.get(lane) or {}
        return stats.setdefault(lane, {"product": lane, "name": record.get("name") or lane, "kind": str(record.get("kind") or ""),
                                       "licence": str(record.get("licence") or ""),
                                       "latest_version": str((record.get("latest") or {}).get("version") or ""), "appears_in": [],
                                       "role_counts": {"rival": 0, "reference": 0, "baseline": 0}, "by_definition": 0, "pcts": [],
                                       "reads": [], "thin": 0, "starred": 0, "grades": tally()})

    for c in comps:
        pid = c["product"]
        s = scores[pid]
        replaced = c.get("baseline")
        if replaced and not c.get("rivals_only") and replaced not in (c.get("lanes") or []):
            st = entry(replaced)
            st["appears_in"].append(pid)
            st["role_counts"]["baseline"] += 1
            st["by_definition"] += 1
        for lane in c.get("lanes") or []:
            if lane == form_lane(c) or lane == pid:
                continue
            role = release.lane_kind(c, lane)
            st = entry(lane)
            if pid not in st["appears_in"]:
                st["appears_in"].append(pid)
            st["role_counts"][role] += 1
            parity = (s.get(lane) or {}).get("parity") or release.lane_score(c.get("rows") or [], lane)
            if release.fit(parity):
                st["pcts"].append(parity["pct"])
                st["reads"].append(parity["pct_read"])
            else:
                st["thin"] += 1
            st["starred"] += int(parity.get("starred", 0))
            for g in GRADES:
                st["grades"][g] += int(parity.get(g, 0))
    out = []
    for st in stats.values():
        pcts, reads = st.pop("pcts"), st.pop("reads")
        st["avg_parity"] = round(sum(pcts) / len(pcts), 1) if pcts else None
        st["avg_read"] = round(sum(reads) / len(reads), 1) if reads else None
        out.append(st)
    return sorted(out, key=lambda r: (-len(r["appears_in"]), r["avg_parity"] is None, -(r["avg_parity"] or 0.0), r["name"].lower()))


def compute(comps: list[dict[str, Any]], products: list[dict[str, Any]], hues: dict[str, str | None] | None = None,
            live: dict[str, dict[str, Any]] | None = None) -> dict[str, Any]:
    by_id = {p["id"]: p for p in products}
    scores = {c["product"]: scored(c) for c in comps}
    apps = board_order([app_stat(c, scores[c["product"]], by_id, hues or {}, live or {}) for c in comps])
    return {"comps": comps, "scores": scores, "by_id": by_id, "apps": apps, "totals": totals(comps, products, apps)}


def summarise(doc: dict[str, Any]) -> dict[str, int]:
    return compute(doc.get("comparisons") or [], doc.get("products") or [])["totals"]


def previous_file(current: str | None) -> tuple[str, Path] | None:
    now_key = release.version_key(current)
    for key, source, path in release.candidates():
        if source != "cache" or not now_key or key >= now_key:
            continue
        match = release.FILE_NAME.match(path.name)
        if match:
            return match.group(1), path
    return None


def previous(current: str | None, memo: dict[str, Any]) -> tuple[str | None, dict[str, int] | None]:
    found = previous_file(current)
    while found is not None:
        version, path = found
        try:
            sha = release.expected_digest(path)
            key = f"{path}:{sha}"
            if key not in memo:
                doc, _ = release.read(path)
                memo.clear()
                memo[key] = summarise(doc)
            return version, memo[key]
        except (OSError, ValueError, KeyError, TypeError, release.ReleaseError):
            release.log.warning("the previous parity release %s could not be read for analytics", path)
            found = previous_file(version)
    return None, None


def revisions(db: Session) -> list[tuple[str | None, str, str]]:
    out = []
    for at, before, after in db.execute(select(RowRevision.at, RowRevision.before, RowRevision.after)):
        for key, cell in (after or {}).items():
            if str(key).startswith("grades."):
                out.append((day_of(iso(at)), grade_of((before or {}).get(key)), grade_of(cell)))
    return out


def testing(db: Session) -> dict[str, Any]:
    outcomes: Counter[str] = Counter()
    by_app: Counter[str] = Counter()
    days: Counter[str] = Counter()
    results = 0
    for observed, product, created in db.execute(select(Result.observed, Result.product_id, Result.created_at)):
        results += 1
        outcomes[str(observed)] += 1
        by_app[str(product)] += 1
        d = day_of(iso(created))
        if d:
            days[d] += 1
    return {"sessions": int(db.scalar(select(func.count(TestSession.id))) or 0), "results": results,
            "by_outcome": [{"outcome": k, "count": n} for k, n in outcomes.most_common()],
            "by_app": [{"product": k, "results": n} for k, n in by_app.most_common()],
            "per_day": [{"date": d, "count": days[d]} for d in sorted(days)]}


def fingerprint(db: Session) -> tuple:
    rel = release.current(db)
    head = (rel.version, rel.sha256, iso(rel.loaded_at), (rel.family or {}).get("read_at")) if rel is not None else (None, None, None, None)
    probe = select(
        select(func.count(Row.id)).scalar_subquery(), select(func.max(Row.updated_at)).scalar_subquery(),
        select(func.max(RowRevision.id)).scalar_subquery(), select(func.max(Comparison.updated_at)).scalar_subquery(),
        select(func.max(Product.updated_at)).scalar_subquery(), select(func.count(Result.id)).scalar_subquery(),
        select(func.max(Result.updated_at)).scalar_subquery(), select(func.count(TestSession.id)).scalar_subquery())
    return (*head, *(iso(v) if hasattr(v, "isoformat") else v for v in db.execute(probe).one()))


def current_comps(db: Session) -> tuple[list[dict[str, Any]], dict[str, str | None]]:
    rows: dict[str, list[Row]] = defaultdict(list)
    for r in db.scalars(select(Row).order_by(Row.product_id, Row.position)):
        rows[r.product_id].append(r)
    comps = []
    for comp in db.scalars(select(Comparison).order_by(Comparison.product_id)):
        if not comp.release:
            continue
        head = release.head_of(comp)
        mine = rows.get(comp.product_id, [])
        doc = release.comparison_doc(db, comp, mine)
        doc["form_lane"] = release.form_of(head)
        doc["_scores"] = doc.pop("scores")
        comps.append(doc)
    hues = {p.id: p.hue for p in db.scalars(select(Product))}
    return comps, hues


def build(db: Session, memo: dict[str, Any] | None = None) -> dict[str, Any]:
    rel = release.current(db)
    version = rel.version if rel is not None else None
    comps, hues = current_comps(db)
    products = release.products(db)
    done = compute(comps, products, hues, versions.current(db, [p for p in products if p.get("kind") == "form"]))
    prev_version, prev_totals = previous(version, memo if memo is not None else {})
    now_totals = done["totals"]
    deltas = {k: (now_totals[k] - prev_totals.get(k, 0)) if prev_totals is not None else None for k in TOTAL_KEYS}
    return {
        "release": {"version": version or "", "released": (rel.released if rel is not None else "") or "",
                    "methodology_version": (rel.methodology_version if rel is not None else "") or "", "previous": prev_version},
        "totals": now_totals, "deltas": deltas, "apps": done["apps"], "categories": categories(done["apps"]),
        "series": series(comps, revisions(db)), "sources": sources(comps, rel.released if rel is not None else None),
        "flows": flows(comps, {a["product"]: a for a in done["apps"]}), "rivals": rivals(comps, done["scores"], done["by_id"]),
        "testing": testing(db),
    }
