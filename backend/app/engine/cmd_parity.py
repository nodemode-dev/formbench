import threading
from collections import defaultdict
from functools import cached_property
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import config, lifecycle
from app.core.db import create_all, iso, new_session, now
from app.engine.commands import CommandError, Ctx, command
from app.models.account import Account
from app.models.parity import GRADES, Comparison, GradeProposal, Product, Row, RowRevision, Source
from app.parity import export, importer, release, tracker, versions

GROUPS = ("adobe", "other", "tools", "active")
GROUP_RANK = {g: i for i, g in enumerate(importer.GROUP_TITLES)}


class Snapshot:
    def __init__(self, db: Session):
        self.products = list(db.scalars(select(Product)))
        self.products.sort(key=lambda p: (tracker.GROUP_ORDER.index(p.ranker_group) if p.ranker_group in tracker.GROUP_ORDER else 9, p.sort, p.id))
        self.comps = {c.product_id: c for c in db.scalars(select(Comparison))}
        self.db = db
        self.by_id = {p.id: p for p in self.products}

    @cached_property
    def rows(self) -> dict[str, list[Row]]:
        out: dict[str, list[Row]] = defaultdict(list)
        for r in self.db.scalars(select(Row).order_by(Row.product_id, Row.position)):
            out[r.product_id].append(r)
        return out

    def scores(self, pid: str) -> dict[str, dict]:
        comp = self.comps.get(pid)
        if comp is None:
            return {}
        if comp.release:
            docs = [{"section": r.section, "retired_in": r.retired_in, "scored": r.scored, "grades": r.grades} for r in self.rows.get(pid, [])]
            return {lane["key"]: release.lane_score(docs, lane["key"]) for lane in comp.lanes}
        rows = [{"scored": r.scored, "grades": r.grades} for r in self.rows.get(pid, [])]
        return {lane["key"]: importer.lane_score(rows, lane["key"]) for lane in comp.lanes}


def form_lane(comp: Comparison) -> str:
    keys = [lane["key"] for lane in comp.lanes]
    if "m" in keys:
        return "m"
    return next((lane["key"] for lane in comp.lanes if lane.get("kind") == "form"), keys[0] if keys else "m")


def account_ref(a: Account | None) -> dict | None:
    if a is None:
        return None
    return {"id": a.id, "handle": a.handle, "display_name": getattr(a, "display_name", "") or a.handle,
            "avatar_url": getattr(a, "avatar_url", None), "role": a.role, "reputation": getattr(a, "reputation", 0) or 0}


def product_dto(snap: Snapshot, p: Product) -> dict:
    comp = snap.comps.get(p.id)
    scores = snap.scores(p.id)
    official = best = None
    if comp is not None:
        official = scores.get(form_lane(comp))
        rivals = [(lane, scores[lane["key"]]) for lane in comp.lanes if lane.get("kind") == "rival" and release.fit(scores.get(lane["key"]))]
        if rivals and release.fit(official):
            lane, s = max(rivals, key=lambda x: x[1]["pct"])
            best = {"name": lane["name"], "pct": s["pct"], "pts": s["pts"], "n": s["n"]}
    shipped = {"version": p.release_version, "date": p.release_date, "url": p.release_url} if p.release_version else None
    return {"id": p.id, "name": p.name, "kind": p.kind, "summary": p.summary, "alt_of": p.alt_of, "group": p.ranker_group,
            "status": p.status, "repository": p.repository, "hue": p.hue, "sort": p.sort, "release": shipped, "commits": p.commits,
            "has_comparison": comp is not None, "official": official, "baseline": comp.baseline_name if comp else None,
            "best_rival": best, "needs_reverify": bool(comp and comp.needs_reverify)}


def row_dto(r: Row) -> dict:
    return {"id": r.id, "product": r.product_id, "position": r.position, "cat": r.cat, "feature": r.feature,
            "baseline_note": r.baseline_note, "sources": r.sources, "confidence": r.confidence, "scored": r.scored,
            "beyond": r.beyond, "dist": r.dist, "added_in": r.added_in, "grades": r.grades, "updated_at": iso(r.updated_at)}


def source_dto(s: Source) -> dict:
    return {"tag": s.tag, "title": s.title, "publisher": s.publisher, "date_read": s.date_read, "url": s.url, "kind": s.kind, "note": s.note}


def need_product(db: Session, pid: str) -> Product:
    p = db.get(Product, pid)
    if p is None:
        raise CommandError(f"No product with id {pid}", 404)
    return p


def need_row(db: Session, rid: str) -> Row:
    r = db.get(Row, rid)
    if r is None:
        raise CommandError(f"No row with id {rid}", 404)
    return r


def seed(db: Session) -> dict:
    if importer.registry_path().is_file():
        registry, comparisons = importer.read_files()
    else:
        registry, comparisons = importer.build_all(tracker.load())
    return importer.upsert(db, registry, comparisons)


@lifecycle.on_startup(order=10)
def release_on_startup() -> None:
    create_all()
    db = new_session()
    try:
        release.boot(db)
        db.commit()
    except Exception:
        db.rollback()
        release.log.exception("the parity release could not be loaded at start")
    finally:
        db.close()


@command("products.list", "List the products of the loaded parity release", {"group": {"type": "string", "enum": list(GROUPS)}}, mutates=False,
         tool="list_products", when="Use to see every product the parity data names, the Form apps first, and which of them have a comparison.")
def products_list(ctx: Ctx, group: str | None = None) -> list[dict]:
    snap = Snapshot(ctx.db)
    records = release.products(ctx.db)
    forms = [p for p in records if p.get("kind") == "form"]
    rest = sorted((p for p in records if p.get("kind") != "form"), key=lambda p: str(p.get("name") or p["id"]).lower())
    live = versions.current(ctx.db, forms)
    out = []
    for p in [*forms, *rest]:
        mine = snap.by_id.get(p["id"]) if p.get("kind") == "form" else None
        if group and (mine is None or mine.ranker_group != group):
            continue
        extra = {"hue": mine.hue, "group": mine.ranker_group, "status": mine.status, "sort": mine.sort} if mine is not None else {}
        head = (snap.comps[p["id"]].release or {}) if p["id"] in snap.comps else {}
        if mine is not None:
            newest = versions.standing((head.get("tested") or {}).get(p["id"]), live.get(p["id"]))["current"]
            extra["release"] = {"version": newest, "date": mine.release_date, "url": mine.release_url} if newest else None
        out.append({**p, **extra, "has_comparison": bool(head)})
    return out


@command("products.get", "Get one product", {"product": {"type": "string", "required": True}}, mutates=False,
         tool="get_product", when="Use to read one product's registry entry and official score.")
def products_get(ctx: Ctx, product: str) -> dict:
    snap = Snapshot(ctx.db)
    if product not in snap.by_id:
        raise CommandError(f"No product with id {product}", 404)
    return product_dto(snap, snap.by_id[product])


@command("comparisons.get", "Get a product's full parity comparison", {"product": {"type": "string", "required": True}}, mutates=False,
         tool="get_comparison", when="Use to read every graded row, lane, source and written section for one product.")
def comparisons_get(ctx: Ctx, product: str) -> dict:
    p = ctx.db.get(Product, product)
    if p is None:
        raise CommandError(f"No product with id {product}", 404)
    key = comparison_key(ctx.db, product)
    if key is None:
        raise CommandError(f"{p.name} has no comparison yet", 404)
    ctx.db.commit()
    with build_lock(product):
        hit = _built.get(product)
        if hit is None or hit[0] != key:
            hit = (key, build_comparison(ctx.db, product))
            _built[product] = hit
    doc = hit[1]
    open_props = ctx.db.execute(select(GradeProposal, Row).join(Row, Row.id == GradeProposal.row_id)
                                .where(Row.product_id == product, GradeProposal.status == "open").order_by(GradeProposal.id.desc()))
    return {**doc, "freshness": release.freshness(doc.get("tested") or {}, doc.get("lanes") or []),
            "proposals": [proposal_dto(ctx.db, pr, row) for pr, row in open_props]}


_built: dict[str, tuple[tuple, dict]] = {}
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def build_lock(product: str) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(product, threading.Lock())


def comparison_key(db: Session, product: str) -> tuple | None:
    comp = db.execute(select(Comparison.id, Comparison.updated_at).where(Comparison.product_id == product)).first()
    if comp is None:
        return None
    rel = release.current(db)
    head = (rel.version, rel.sha256, iso(rel.loaded_at), (rel.family or {}).get("read_at")) if rel is not None else (None, None, None, None)
    probe = select(
        select(func.count(Row.id)).where(Row.product_id == product).scalar_subquery(),
        select(func.max(Row.updated_at)).where(Row.product_id == product).scalar_subquery(),
        select(func.count(Source.id)).where(Source.comparison_id == comp.id).scalar_subquery(),
        select(func.max(Source.id)).where(Source.comparison_id == comp.id).scalar_subquery())
    return (*head, comp.id, iso(comp.updated_at), *(iso(v) if hasattr(v, "isoformat") else v for v in db.execute(probe).one()))


def build_comparison(db: Session, product: str) -> dict:
    comp = db.scalars(select(Comparison).where(Comparison.product_id == product)).one()
    rows = list(db.scalars(select(Row).where(Row.product_id == product).order_by(Row.position)))
    doc = release.comparison_doc(db, comp, rows)
    rel = release.current(db)
    records = {p["id"]: p for p in release.products(db)}
    baseline = doc.get("baseline")
    wanted = [records[p] for p in {*(doc.get("lanes") or []), baseline} if p in records]
    live = versions.current(db, wanted)
    return {**doc, "release": {"version": rel.version if rel is not None else comp.release_version},
            "lane_names": release.lane_names(db, comp, doc),
            "baseline_lane": release.baseline_lane(doc, doc["rows"], {p["id"]: p.get("name") or p["id"] for p in wanted}),
            "current": live,
            "standing": {lane: versions.standing((doc.get("tested") or {}).get(lane), live.get(lane)) for lane in doc.get("lanes") or []}}


@command("overview.get", "Summarise parity across every product", mutates=False, tool="get_overview",
         when="Use first for the big picture: every Form app's parity and Beyond scores with their ranks among its rivals, how many grades have an asterisk, and freshness; best first, apps without a rank last.")
def overview_get(ctx: Ctx) -> dict:
    snap = Snapshot(ctx.db)
    by_id = {p["id"]: p for p in release.products(ctx.db)}
    live = versions.current(ctx.db, [p for p in by_id.values() if p.get("kind") == "form"])
    board = release.board([release.board_item(comp, snap.rows.get(pid, []), by_id, live) for pid, comp in snap.comps.items() if comp.release])
    dtos = [product_dto(snap, p) for p in snap.products]
    built = [d for d in dtos if d["official"] and d["official"]["n"]]
    pts = sum(d["official"]["pts"] for d in built)
    n = sum(d["official"]["n"] for d in built)
    ahead = [d["id"] for d in built if d["best_rival"] and d["official"]["pct"] >= d["best_rival"]["pct"]]
    behind = [{"product": d["id"], "rival": d["best_rival"]["name"]} for d in built if d["best_rival"] and d["official"]["pct"] < d["best_rival"]["pct"]]
    ranked = [d for d in built if release.fit(d["official"])]
    low = min(ranked, key=lambda d: d["official"]["pct"], default=None)
    counted = [p for p in snap.products if p.commits is not None]
    return {
        "release": release.status(ctx.db), "board": board,
        "built": len(built), "total": len(dtos),
        "mean_pct": round(sum(d["official"]["pct"] for d in ranked) / len(ranked), 1) if ranked else 0.0,
        "pts": pts, "rows": n, "overall_pct": round(pts / n * 100, 1) if n else 0.0,
        "ahead": ahead, "behind": behind,
        "lowest": {"product": low["id"], "pct": low["official"]["pct"], "baseline": low["baseline"] or ""} if low else None,
        "commits": {"total": sum(p.commits or 0 for p in counted), "counted": len(counted),
                    "items": [{"product": p.id, "name": p.name, "version": p.release_version or "", "commits": p.commits or 0} for p in counted]},
        "groups": [{"id": g, "label": importer.GROUP_TITLES[g], "products": [d["id"] for d in dtos if d["group"] == g]} for g in GROUPS],
        "products": dtos,
    }


def revision_dto(rev: RowRevision, accounts: dict[int, Account]) -> dict:
    return {"id": rev.id, "row": rev.row_id, "account": account_ref(accounts.get(rev.account_id)), "at": iso(rev.at),
            "reason": rev.reason, "before": rev.before, "after": rev.after}


def proposal_dto(db: Session, pr: GradeProposal, row: Row | None = None) -> dict:
    row = row or db.get(Row, pr.row_id)
    return {"id": pr.id, "row": pr.row_id, "product": row.product_id if row else "", "feature": row.feature if row else "",
            "lane": pr.lane, "grade": pr.grade, "evidence": pr.evidence, "release": pr.release, "status": pr.status,
            "account": account_ref(db.get(Account, pr.account_id)), "created_at": iso(pr.created_at),
            "resolved_by": account_ref(db.get(Account, pr.resolved_by)) if pr.resolved_by else None,
            "resolved_at": iso(pr.resolved_at) if pr.resolved_at else None, "note": pr.note}


def history(db: Session, rid: str, limit: int = 50) -> list[dict]:
    revs = list(db.scalars(select(RowRevision).where(RowRevision.row_id == rid).order_by(RowRevision.at.desc(), RowRevision.id.desc()).limit(limit)))
    accounts = {a.id: a for a in db.scalars(select(Account).where(Account.id.in_([r.account_id for r in revs if r.account_id])))} if revs else {}
    return [revision_dto(r, accounts) for r in revs]


@command("rows.get", "Get one row with its history and open proposals", {"row": {"type": "string", "required": True}}, mutates=False,
         tool="get_row", when="Use to read one feature row in full: every lane's grade and evidence, sources, change history and proposals.")
def rows_get(ctx: Ctx, row: str) -> dict:
    r = need_row(ctx.db, row)
    snap = Snapshot(ctx.db)
    comp = snap.comps[r.product_id]
    cats = comp.categories
    category = cats[r.cat] if 0 <= r.cat < len(cats) else {"name": "", "short": ""}
    sources = [source_dto(s) for s in ctx.db.scalars(select(Source).where(Source.comparison_id == comp.id, Source.tag.in_(r.sources or [])).order_by(Source.tag))]
    proposals = ctx.db.scalars(select(GradeProposal).where(GradeProposal.row_id == r.id).order_by(GradeProposal.id.desc()))
    return {"row": row_dto(r), "product": product_dto(snap, snap.by_id[r.product_id]), "lanes": comp.lanes, "category": category,
            "sources": sources, "history": history(ctx.db, r.id), "proposals": [proposal_dto(ctx.db, pr, r) for pr in proposals]}


@command("rows.history", "List the change history of a row", {"row": {"type": "string", "required": True}, "limit": {"type": "integer"}},
         mutates=False, tool="get_row_history", when="Use to see who changed a row's grade or wording and why.")
def rows_history(ctx: Ctx, row: str, limit: int = 50) -> list[dict]:
    need_row(ctx.db, row)
    return history(ctx.db, row, max(1, min(limit, 200)))


@command("search.query", "Search products and feature rows", {"q": {"type": "string", "required": True, "maxLength": 200}, "limit": {"type": "integer"}},
         mutates=False, tool="search_parity", when="Use to find a feature or product by words, such as 'curves' or 'batch export'.")
def search_query(ctx: Ctx, q: str, limit: int = 20) -> dict:
    needle = q.strip().lower()
    limit = max(1, min(limit, 100))
    if not needle:
        return {"products": [], "rows": []}
    snap = Snapshot(ctx.db)
    products = [product_dto(snap, p) for p in snap.products if needle in f"{p.id} {p.name} {p.alt_of} {p.summary} {p.kind}".lower()][:limit]
    found = []
    for p in snap.products:
        for r in snap.rows.get(p.id, []):
            blob = f"{r.feature} {r.baseline_note} " + " ".join(c.get("evidence", "") for c in r.grades.values())
            if needle in blob.lower():
                found.append({"row": row_dto(r), "product": p.id})
                if len(found) >= limit:
                    return {"products": products, "rows": found}
    return {"products": products, "rows": found}


def marked(comp: Comparison, lane: str, cell: dict[str, Any]) -> dict[str, Any]:
    head = comp.release or {}
    if not any("starred" in ((s or {}).get("parity") or {}) for s in ((comp.score_check or {}).get("scores") or {}).values()):
        return cell
    return release.marks(cell, lane == head.get("baseline"))


def apply_row(ctx: Ctx, r: Row, changes: dict[str, Any], reason: str) -> dict:
    before = {}
    after = {}
    for k, v in changes.items():
        if k == "grade_cell":
            lane, cell = v
            old = r.grades.get(lane)
            cell = marked(ctx.db.get(Comparison, r.comparison_id), lane, cell)
            if old != cell:
                before[f"grades.{lane}"] = old
                after[f"grades.{lane}"] = cell
                r.grades = {**r.grades, lane: cell}
        elif getattr(r, k) != v:
            before[k] = getattr(r, k)
            after[k] = v
            setattr(r, k, v)
    if after:
        r.updated_by = ctx.account_id
        ctx.db.add(RowRevision(row_id=r.id, account_id=ctx.account_id, reason=reason, before=before, after=after))
        comp = ctx.db.get(Comparison, r.comparison_id)
        comp.updated_by = ctx.account_id
        comp.updated_at = now()
        ctx.db.flush()
        ctx.emit("row.updated", row=r.id, product=r.product_id, before=before, after=after, reason=reason)
    return {"before": before, "after": after}


@command("rows.update", "Change a row's grade, evidence or wording", {
    "row": {"type": "string", "required": True}, "reason": {"type": "string", "required": True, "maxLength": 1000},
    "lane": {"type": "string"}, "grade": {"type": "string", "enum": list(GRADES)}, "evidence": {"type": "string", "maxLength": 4000},
    "feature": {"type": "string", "maxLength": 1000}, "baseline_note": {"type": "string", "maxLength": 2000},
    "sources": {"type": "array"}, "confidence": {"type": "string", "maxLength": 20}, "scored": {"type": "boolean"}},
    role="maintainer", scope="maintain", tool="update_row", when="Use only when a maintainer corrects a row; always give the reason.")
def rows_update(ctx: Ctx, row: str, reason: str, lane: str | None = None, grade: str | None = None, evidence: str | None = None,
                feature: str | None = None, baseline_note: str | None = None, sources: list | None = None,
                confidence: str | None = None, scored: bool | None = None) -> dict:
    r = need_row(ctx.db, row)
    comp = ctx.db.get(Comparison, r.comparison_id)
    changes: dict[str, Any] = {}
    if grade is not None or evidence is not None:
        key = lane or form_lane(comp)
        if key not in [la["key"] for la in comp.lanes]:
            raise CommandError(f"{comp.product_id} has no lane {key}", 422)
        cell = dict(r.grades.get(key) or {"grade": "none", "evidence": ""})
        cell.pop("support", None)
        if grade is not None:
            cell["grade"] = grade
        if evidence is not None:
            cell["evidence"] = evidence
        changes["grade_cell"] = (key, cell)
    for k, v in (("feature", feature), ("baseline_note", baseline_note), ("sources", sources), ("confidence", confidence), ("scored", scored)):
        if v is not None:
            changes[k] = [str(x) for x in v] if k == "sources" else v
    apply_row(ctx, r, changes, reason)
    return row_dto(r)


@command("rows.create", "Add a feature row to a comparison", {
    "product": {"type": "string", "required": True}, "cat": {"type": "integer", "required": True},
    "feature": {"type": "string", "required": True, "maxLength": 1000}, "grade": {"type": "string", "required": True, "enum": list(GRADES)},
    "reason": {"type": "string", "required": True, "maxLength": 1000}, "evidence": {"type": "string", "maxLength": 4000},
    "baseline_note": {"type": "string", "maxLength": 2000}},
    role="maintainer", scope="maintain", tool="create_row", when="Use only when a maintainer adds a new feature to compare.")
def rows_create(ctx: Ctx, product: str, cat: int, feature: str, grade: str, reason: str, evidence: str = "", baseline_note: str = "") -> dict:
    comp = ctx.db.scalar(select(Comparison).where(Comparison.product_id == product))
    if comp is None:
        raise CommandError(f"{product} has no comparison", 404)
    if not 0 <= cat < len(comp.categories):
        raise CommandError(f"cat must be between 0 and {len(comp.categories) - 1}", 422)
    position = (ctx.db.scalar(select(func.max(Row.position)).where(Row.comparison_id == comp.id)) or 0) + 1
    r = Row(id=importer.next_local_row_id(ctx.db, product), comparison_id=comp.id, product_id=product, position=position, cat=cat, feature=feature,
            baseline_note=baseline_note, sources=[], confidence="", scored=True, beyond=False, dist=False, added_in=comp.tested_version,
            grades={form_lane(comp): marked(comp, form_lane(comp), {"grade": grade, "evidence": evidence})}, extra={}, updated_by=ctx.account_id)
    ctx.db.add(r)
    ctx.db.add(RowRevision(row_id=r.id, account_id=ctx.account_id, reason=reason, before={}, after={"feature": feature, "grade": grade}))
    ctx.db.flush()
    ctx.emit("row.updated", row=r.id, product=r.product_id, before={}, after={"feature": feature, "grade": grade}, reason=reason)
    return row_dto(r)


@command("proposals.create", "Propose a different grade for a row", {
    "row": {"type": "string", "required": True}, "grade": {"type": "string", "required": True, "enum": list(GRADES)},
    "evidence": {"type": "string", "required": True, "maxLength": 4000}, "lane": {"type": "string"}, "release": {"type": "string", "maxLength": 40}},
    role="tester", scope="test", tool="propose_grade", rate="30/hour",
    when="Use when testing shows a row's official grade is wrong; give the evidence a maintainer can check.")
def proposals_create(ctx: Ctx, row: str, grade: str, evidence: str, lane: str | None = None, release: str | None = None) -> dict:
    account = ctx.require("tester")
    r = need_row(ctx.db, row)
    comp = ctx.db.get(Comparison, r.comparison_id)
    key = lane or form_lane(comp)
    if key not in [la["key"] for la in comp.lanes]:
        raise CommandError(f"{comp.product_id} has no lane {key}", 422)
    pr = GradeProposal(row_id=r.id, lane=key, account_id=account.id, grade=grade, evidence=evidence, release=release)
    ctx.db.add(pr)
    ctx.db.flush()
    return proposal_dto(ctx.db, pr, r)


@command("proposals.list", "List grade proposals", {"product": {"type": "string"}, "status": {"type": "string", "enum": ["open", "accepted", "rejected"]},
                                                      "limit": {"type": "integer"}}, mutates=False, tool="list_proposals",
         when="Use to review proposed grade changes, by default the newest first.")
def proposals_list(ctx: Ctx, product: str | None = None, status: str | None = None, limit: int = 50) -> list[dict]:
    q = select(GradeProposal, Row).join(Row, Row.id == GradeProposal.row_id)
    if product:
        q = q.where(Row.product_id == product)
    if status:
        q = q.where(GradeProposal.status == status)
    q = q.order_by(GradeProposal.id.desc()).limit(max(1, min(limit, 200)))
    return [proposal_dto(ctx.db, pr, r) for pr, r in ctx.db.execute(q)]


@command("proposals.resolve", "Accept or reject a grade proposal", {
    "proposal": {"type": "integer", "required": True}, "decision": {"type": "string", "required": True, "enum": ["accept", "reject"]},
    "note": {"type": "string", "maxLength": 1000}}, role="maintainer", scope="maintain", tool="resolve_proposal",
    when="Use when a maintainer decides a proposed grade; accepting applies the grade to the row.")
def proposals_resolve(ctx: Ctx, proposal: int, decision: str, note: str = "") -> dict:
    pr = ctx.db.get(GradeProposal, proposal)
    if pr is None:
        raise CommandError("No such proposal", 404)
    if pr.status != "open":
        raise CommandError(f"This proposal is already {pr.status}", 409)
    r = need_row(ctx.db, pr.row_id)
    if decision == "accept":
        cell = {"grade": pr.grade, "evidence": pr.evidence or (r.grades.get(pr.lane) or {}).get("evidence", "")}
        apply_row(ctx, r, {"grade_cell": (pr.lane, cell)}, f"Accepted proposal {pr.id}" + (f": {note}" if note else ""))
    pr.status = "accepted" if decision == "accept" else "rejected"
    pr.resolved_by = ctx.account_id
    pr.resolved_at = now()
    pr.note = note
    ctx.db.flush()
    out = proposal_dto(ctx.db, pr, r)
    ctx.emit("proposal.resolved", audience=pr.account_id, proposal=out)
    return out


@command("products.update", "Edit a product's registry entry", {
    "product": {"type": "string", "required": True}, "name": {"type": "string", "maxLength": 80}, "repository": {"type": "string", "maxLength": 200},
    "hue": {"type": "string", "maxLength": 20}, "status": {"type": "string", "maxLength": 20},
    "group": {"type": "string", "enum": list(GROUPS)}, "release_version": {"type": "string", "maxLength": 40},
    "release_url": {"type": "string", "maxLength": 300}, "release_date": {"type": "string", "maxLength": 40}},
    role="admin", scope="admin", tool="update_product", when="Use only when an admin edits a product's name, group, repository or release.")
def products_update(ctx: Ctx, product: str, name: str | None = None, repository: str | None = None, hue: str | None = None,
                    status: str | None = None, group: str | None = None, release_version: str | None = None,
                    release_url: str | None = None, release_date: str | None = None) -> dict:
    p = need_product(ctx.db, product)
    for attr, value in (("name", name), ("repository", repository), ("hue", hue), ("status", status), ("ranker_group", group),
                        ("release_version", release_version), ("release_url", release_url), ("release_date", release_date)):
        if value is not None:
            setattr(p, attr, value)
    ctx.db.flush()
    snap = Snapshot(ctx.db)
    return product_dto(snap, snap.by_id[product])


@command("parity.import_legacy", "Rebuild the registry and comparisons from a parity tracker file (v3.1 or v5.x)", {
    "file": {"type": "string"}, "write_json": {"type": "boolean"}}, role="admin", scope="admin", tool="import_legacy_parity",
    when="Use to rebuild data/registry.json and data/parity from a tracker HTML file (the shipped v5.16 when no file is given); it also loads them into the database.")
def parity_import_legacy(ctx: Ctx, file: str | None = None, write_json: bool = False) -> dict:
    t = tracker.load(file)
    registry, comparisons = importer.build_all(t)
    written = importer.write_json(registry, comparisons) if write_json else []
    counts = importer.upsert(ctx.db, registry, comparisons)
    return {"source": str(t.path), **counts, "written": len(written), "paths": written}


@command("parity.verify_import", "Check imported scores against the tracker's own totals", mutates=False, tool="verify_parity_import",
         when="Use to confirm every lane's points and grade counts match the tracker they were imported from; mismatches should be zero.")
def parity_verify_import(ctx: Ctx) -> dict:
    snap = Snapshot(ctx.db)
    if not snap.comps:
        seed(ctx.db)
        snap = Snapshot(ctx.db)
    out = []
    mismatches = 0
    for p in snap.products:
        comp = snap.comps.get(p.id)
        if comp is None:
            continue
        actual = snap.scores(p.id)
        lanes = []
        if comp.release:
            got = release.comparison_doc(ctx.db, comp, snap.rows.get(p.id, []))["scores"]
            for key, exp in (comp.score_check.get("scores") or {}).items():
                bad = release.mismatches(exp, got.get(key))
                mismatches += 1 if bad else 0
                lanes.append({"lane": key, "name": key, "expected": exp, "actual": got.get(key), "mismatch": bad})
        for exp in comp.score_check.get("rows", []):
            got = actual.get(exp.get("key") or "", {})
            fields = ("pts", "n", "full", "partial", "none")
            exp = dict(exp)
            if exp.get("full", 0) + exp.get("partial", 0) + exp.get("none", 0) != exp.get("n"):
                exp["none"] = exp["n"] - exp.get("full", 0) - exp.get("partial", 0)
            bad = [f for f in fields if got.get(f) != exp.get(f)]
            mismatches += 1 if bad else 0
            lanes.append({"lane": exp.get("key"), "name": exp["name"], "expected": {f: exp.get(f) for f in fields},
                          "actual": {f: got.get(f) for f in fields}, "mismatch": bad})
        out.append({"product": p.id, "rows": len(snap.rows.get(p.id, [])), "lanes": lanes})
    return {"comparisons": len(out), "mismatches": mismatches, "products": out}


def db_comparisons(db: Session, snap: Snapshot, product: str | None = None) -> dict[str, dict]:
    comparisons = {}
    for p in snap.products:
        comp = snap.comps.get(p.id)
        if comp is None or (product and p.id != product):
            continue
        sources = [{c: getattr(s, c) for c in ("tag", "title", "publisher", "date_read", "url", "kind", "note")}
                   for s in db.scalars(select(Source).where(Source.comparison_id == comp.id).order_by(Source.tag))]
        comparisons[p.id] = {
            "product": p.id, "legacy_id": p.legacy_id, "title": comp.title, "h1": comp.h1,
            "baseline": {"name": comp.baseline_name, "note": comp.baseline_note, "extra": comp.baseline_extra},
            "revision": comp.revision, "tested_version": comp.tested_version, "lanes": comp.lanes, "categories": comp.categories,
            "sections": comp.sections, "refs": comp.refs, "legacy": comp.legacy, "score_check": comp.score_check, "sources": sources,
            "rows": [{"id": r.id, "position": r.position, "cat": r.cat, "feature": r.feature, "baseline_note": r.baseline_note,
                      "sources": r.sources, "confidence": r.confidence, "scored": r.scored, "beyond": r.beyond, "dist": r.dist,
                      "added_in": r.added_in, "grades": r.grades, "extra": r.extra} for r in snap.rows.get(p.id, [])]}
    return comparisons


def tracker_exports() -> Path:
    return (config.DATA_DIR / "exports").resolve()


def tracker_trusted(ctx: Ctx) -> bool:
    return ctx.operator or (ctx.via in ("window", "cli") and ctx.scopes is None)


def tracker_html_path(name: str, value: str) -> Path:
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in value):
        raise CommandError(f"{name} must not contain control characters", 422)
    target = Path(value).expanduser().resolve()
    if target.suffix.lower() not in (".html", ".htm"):
        raise CommandError(f"{name} must be an .html file", 422)
    return target


def tracker_template(ctx: Ctx, file: str | None) -> Path | None:
    if not file or tracker_trusted(ctx):
        return Path(file) if file else None
    target = tracker_html_path("file", file)
    if not any(target.is_relative_to(d) for d in (tracker_exports(), config.REPO_DATA_DIR.resolve())):
        raise CommandError("Agents and access tokens read a tracker template only from exports/ or the shipped data", 403)
    return target


def tracker_target(ctx: Ctx, path: Path, overwrite: bool) -> Path:
    target = tracker_html_path("out", str(path))
    exports = tracker_exports()
    if not tracker_trusted(ctx) and not target.is_relative_to(exports):
        raise CommandError(f"Agents and access tokens write the tracker only inside {exports}; leave out empty or name a file there", 403)
    given = Path(path).expanduser().absolute()
    if not overwrite and (given.is_symlink() or target.exists() or target.is_symlink()):
        raise CommandError(f"{target} already exists; pass overwrite=true to replace it", 409)
    return target


def tracker_write(ctx: Ctx, result: export.Result, target: Path, overwrite: bool) -> Path:
    try:
        return export.write(result, target, overwrite, None if tracker_trusted(ctx) else tracker_exports())
    except FileExistsError:
        raise CommandError(f"{target} already exists; pass overwrite=true to replace it", 409) from None
    except PermissionError as err:
        raise CommandError(f"the tracker could not be written: {err}", 403) from None


@command("parity.export_tracker", "Write the parity tracker HTML from FormBench's grades", {
    "file": {"type": "string", "description": "The tracker to use as the template; the shipped one when empty"},
    "out": {"type": "string", "description": "Where to write it, an .html file; exports/ in FormBench's data folder when empty"},
    "overwrite": {"type": "boolean", "description": "Replace the file at out when it already exists"}},
    role="admin", scope="admin", tool="export_parity_tracker",
    when="Use to publish the parity tracker from FormBench: every page and score the template has, with the grades as FormBench holds them now.")
def parity_export_tracker(ctx: Ctx, file: str | None = None, out: str | None = None, overwrite: bool = False) -> dict:
    target = tracker_target(ctx, Path(out), overwrite) if out else None
    template = tracker.load(tracker_template(ctx, file))
    snap = Snapshot(ctx.db)
    if not snap.comps:
        seed(ctx.db)
        snap = Snapshot(ctx.db)
    result = export.build(template, db_comparisons(ctx.db, snap), importer.lane_score)
    stamp = now().strftime("%Y%m%d-%H%M%S")
    if target is None:
        target = tracker_target(ctx, tracker_exports() / f"FormAI-Parity-Tracker-{template.revision}-formbench-{stamp}.html", overwrite)
    tracker_write(ctx, result, target, overwrite)
    return {"path": str(target), "template": str(template.path), "revision": template.revision, "changed_cells": result.changed,
            "same_as_template": result.html == template.path.read_text(encoding="utf-8"),
            "pages": [{"product": p.product, "changed_cells": p.changed_cells, "rewritten": p.rewritten, "skipped": p.skipped,
                       "rows_not_in_tracker": p.extra_rows} for p in result.pages if p.changed_cells or p.skipped or p.extra_rows]}


@command("parity.import", "Load data/registry.json and data/parity into the database", {"product": {"type": "string"}},
         role="admin", scope="admin", tool="import_parity", when="Use after editing the data files to apply them to the database.")
def parity_import(ctx: Ctx, product: str | None = None) -> dict:
    registry, comparisons = importer.read_files(product)
    return importer.upsert(ctx.db, registry, comparisons, product)


@command("parity.export", "Write the database back to data/registry.json and data/parity", {"product": {"type": "string"}},
         role="admin", scope="admin", tool="export_parity", when="Use to save grading changes made in the app back into the data files.")
def parity_export(ctx: Ctx, product: str | None = None) -> dict:
    snap = Snapshot(ctx.db)
    revision = next((c.revision for c in snap.comps.values() if c.revision), tracker.REVISION)
    registry = {"format": "formbench-registry", "format_version": 1, "revision": revision,
                "groups": [{"id": g, "label": importer.GROUP_TITLES[g]} for g in GROUPS],
                "products": [{c.name: getattr(p, c.name) for c in Product.__table__.columns if c.name not in ("created_at", "updated_at")} for p in snap.products]}
    comparisons = db_comparisons(ctx.db, snap, product)
    if product:
        path = importer.write_text_atomic(importer.export_parity_dir() / f"{product}.json", importer.dumps(comparisons[product]))
        return {"written": [str(path)]}
    return {"written": importer.write_json(registry, comparisons)}
