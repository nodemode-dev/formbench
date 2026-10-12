import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.parity import htmltree, jslit

Fix = Callable[[str], str]

_RX = re.compile(r"var RX=/(.+?)/gi;")
_JSON_DATA = re.compile(r"<script\b[^>]*\bid=\"data\"[^>]*type=\"application/json\"[^>]*>(.*?)</script>", re.S)
_TITLE = re.compile(r"<title>(.*?)</title>", re.S)
_VERSION = re.compile(r"(?<![\w.])v?(\d+\.\d+(?:\.\d+)?)(?![\w.]*\d)")
_GRADED = re.compile(r"(?:graded|traced)(?: rows traced)? at v?(\d+\.\d+(?:\.\d+)?)")
_EXPR = r"(D(?:\.[A-Za-z_]\w*)+|[A-Z][A-Z_0-9]+)"
_BIND = (
    re.compile(r"\(\s*\"([\w-]+)\"\s*,\s*" + _EXPR + r"\s*[,)]"),
    re.compile(r"(?:getElementById|el)\(\"([\w-]+)\"\)(?:(?!getElementById|el\(\")[^;{}]){0,60}?;\s*(?:if\s*\(!\w+\)\s*return\s*;\s*)?" + _EXPR + r"\.(?:forEach|map)"),
    re.compile(r"\[\s*\"([\w-]+)\"\s*,\s*" + _EXPR + r"\s*\]"),
)
_NOT_BOUND = re.compile(r"^(?:lane|lane2|sc|sc2|big|big2|rs|vp|m|n)-|^(?:mx|bx|srclist|rowcount|ruler|ruler2|implists|leadtables|cols)$")


def identity(text: str) -> str:
    return text


@dataclass
class Page:
    legacy_id: str
    product: str
    name: str
    html: str
    tree: htmltree.Node
    vars: dict[str, Any]
    data: dict[str, Any]
    fix: Fix
    title: str = ""
    lanes: list[dict[str, Any]] = field(default_factory=list)
    rows: list[dict[str, Any]] = field(default_factory=list)
    categories: list[dict[str, str]] = field(default_factory=list)
    sources: dict[str, dict[str, str]] = field(default_factory=dict)
    legacy: dict[str, Any] = field(default_factory=dict)
    bindings: dict[str, Any] = field(default_factory=dict)
    names: dict[str, str] = field(default_factory=dict)
    tested_version: str | None = None

    def lane_name(self, key: str) -> str:
        return self.names.get(key) or next((lane["name"] for lane in self.lanes if lane["key"] == key), key)


def canon_fixer(html: str, page_vars: dict[str, Any]) -> Fix:
    canon = page_vars.get("CANON")
    found = _RX.search(html)
    if not isinstance(canon, dict) or not found:
        return identity
    rx = re.compile(found.group(1), re.I | re.A)
    lookup = {k.lower(): v for k, v in canon.items()}

    def fix(text: str) -> str:
        if not text or not isinstance(text, str):
            return text
        return rx.sub(lambda m: m.group(1) + lookup.get(m.group(2).lower(), m.group(2)), text)
    return fix


def canon_key(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (text or "").lower())


def join_and(items: list[str]) -> str:
    items = [i for i in items if i]
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1] if items else ""


def open_page(legacy_id: str, product: str, name: str, html: str) -> Page:
    page_vars = jslit.page_vars(html)
    data = page_vars.get("D") if isinstance(page_vars.get("D"), dict) else None
    if data is None:
        found = _JSON_DATA.search(html)
        data = json.loads(found.group(1)) if found else {}
    title = _TITLE.search(html)
    page = Page(legacy_id=legacy_id, product=product, name=name, html=html, tree=htmltree.parse(html), vars=page_vars,
                data=data, fix=canon_fixer(html, page_vars), title=htmltree.clean(title.group(1)) if title else "")
    return page


def resolve_expr(page: Page, expr: str) -> Any:
    parts = expr.split(".")
    value: Any = page.data if parts[0] == "D" else page.vars.get(parts[0])
    for part in parts[1:]:
        value = value.get(part) if isinstance(value, dict) else None
    return value


def discover_bindings(page: Page) -> dict[str, Any]:
    found: dict[str, Any] = {}
    for body in jslit.scripts(page.html):
        for pattern in _BIND:
            for m in pattern.finditer(body):
                ident, expr = m.group(1), m.group(2)
                if _NOT_BOUND.search(ident) or ident in found:
                    continue
                value = resolve_expr(page, expr)
                if isinstance(value, list):
                    found[ident] = value
    return found


def cell_parts(cell: Any, fix: Fix, names: tuple[str, ...] | None = None) -> tuple[dict[str, str], dict[str, Any]]:
    seq = cell if isinstance(cell, list) else [cell]
    grade = seq[0] if seq and isinstance(seq[0], str) else "none"
    evidence = seq[1] if len(seq) > 1 and isinstance(seq[1], str) else ""
    rest: dict[str, Any] = {}
    for i, value in enumerate(seq[2:]):
        if value in (None, "", []):
            continue
        if names is not None and i < len(names):
            key = names[i]
        elif i == 0 and isinstance(value, list):
            key = "sources"
        elif isinstance(value, str) and value.startswith(("http://", "https://")):
            key = "url"
        elif i == 0:
            key = "note"
        elif i == 1:
            key = "status"
        else:
            key = f"item{i + 2}"
        rest[key] = value
    return {"grade": grade, "evidence": fix(evidence)}, rest


def make_row(page: Page, r: dict[str, Any], lane_keys: list[str], *, scored: bool, beyond: bool, mapped: set[str],
             feature: str | None = None, baseline_note: str | None = None, sources: list[str] | None = None,
             confidence: str | None = None, added_in: str | None = None,
             cell_names: dict[str, tuple[str, ...]] | None = None) -> dict[str, Any]:
    grades: dict[str, dict[str, str]] = {}
    cells: dict[str, dict[str, Any]] = {}
    for key in lane_keys:
        if key not in r:
            continue
        grade, rest = cell_parts(r[key], page.fix, (cell_names or {}).get(key))
        grades[key] = grade
        if rest:
            cells[key] = rest
    skip = mapped | set(lane_keys)
    extra = {k: v for k, v in r.items() if k not in skip}
    if cells:
        extra["cells"] = cells
    return {
        "cat": int(r.get("cat", 0)),
        "feature": page.fix(feature if feature is not None else str(r.get("f", ""))),
        "baseline_note": page.fix(baseline_note if baseline_note is not None else str(r.get("kn") or "")),
        "sources": list(sources if sources is not None else (r.get("src") or [])),
        "confidence": confidence if confidence is not None else str(r.get("conf") or ""),
        "scored": scored,
        "beyond": beyond,
        "dist": bool(r.get("dist")),
        "added_in": added_in,
        "grades": grades,
        "extra": extra,
    }


def source_entries(page: Page, src: dict[str, Any]) -> None:
    labels: dict[str, str] = {}
    for key, s in src.items():
        page.sources[key] = {
            "tag": key,
            "title": page.fix(str(s.get("name") or s.get("title") or "")),
            "publisher": page.fix(str(s.get("by") or s.get("publisher") or "")),
            "date_read": str(s.get("date") or ""),
            "url": str(s.get("url") or ""),
            "kind": str(s.get("kind") or ""),
            "note": page.fix(str(s.get("note") or "")),
        }
        label = s.get("tag")
        if isinstance(label, str) and label and label != key:
            labels[key] = label
    if labels:
        page.legacy["source_labels"] = labels


def categories(page: Page, cats: list[str], short: list[str] | None) -> None:
    short = short or []
    page.categories = [{"name": page.fix(c), "short": page.fix(short[i] if i < len(short) and short[i] else c)} for i, c in enumerate(cats)]


def set_lanes(page: Page, pairs: list[tuple[str, str]], scores: dict[str, Any], form_key: str) -> None:
    by_canon = {canon_key(r["name"]): r["name"] for r in scores.get("rows", [])}
    lanes = []
    for key, label in pairs:
        if key == form_key:
            lanes.append({"key": key, "name": page.name, "kind": "form"})
            continue
        name = by_canon.get(canon_key(label)) or page.fix(label)
        kind = "own" if re.fullmatch(r"own engine", name, re.I) else "rival"
        lanes.append({"key": key, "name": name, "kind": kind})
    page.lanes = lanes


def who_version(page: Page) -> str | None:
    who = page.tree.find(lambda n: n.has_class("who"))
    first = next(iter(who.tagged("span")), None) if who is not None else None
    text = first.text() if first is not None else ""
    if not text and isinstance(page.data.get("who"), dict):
        text = str(page.data["who"].get("m") or "")
    graded = _GRADED.search(text)
    if graded:
        return graded.group(1)
    found = _VERSION.search(text)
    return found.group(1) if found else None


def d_page(page: Page, scores: dict[str, Any]) -> None:
    d = page.data
    pairs = [(b[0], b[1]) for b in page.vars.get("B", [])]
    set_lanes(page, pairs, scores, "m")
    keys = [k for k, _ in pairs]
    categories(page, d.get("cats", []), d.get("short"))
    mapped = {"cat", "f", "src", "conf", "kn", "dist", "beyond"}
    sources_for: Callable[[dict[str, Any]], list[str] | None] = lambda r: None
    if isinstance(d.get("src"), dict):
        source_entries(page, d["src"])
    elif page.legacy_id == "lit":
        page.sources["AH"] = {"tag": "AH", "title": "Adobe Lightroom Classic help", "publisher": "Adobe", "date_read": "",
                              "url": "", "kind": "vendor", "note": "What's new in Lightroom Classic: 15.6, 15.5 and 15.4, read for this page."}
        sources_for = lambda r: ["AH"]
    elif isinstance(page.vars.get("SRC"), dict):
        conf = page.vars.get("CONF", {})
        tags = {"AD": ("doc", "Anthropic", "vendor"), "SC": ("shot", "", "screenshot")}
        for tag, (code, publisher, kind) in tags.items():
            page.sources[tag] = {"tag": tag, "title": conf.get(code, tag), "publisher": publisher, "date_read": "", "url": "",
                                 "kind": kind, "note": ""}
        src_map = page.vars["SRC"]
        sources_for = lambda r: [t for t in str(src_map.get(r.get("conf"), "")).split("+") if t]
    rows = []
    for r in d.get("rows", []):
        beyond = bool(r.get("beyond"))
        rows.append(make_row(page, r, keys, scored=not r.get("dist") and not beyond, beyond=beyond, mapped=mapped,
                             sources=sources_for(r)))
    for r in d.get("beyond") or []:
        rows.append(make_row(page, r, keys, scored=False, beyond=True, mapped=mapped, sources=sources_for(r)))
    page.rows = rows
    if isinstance(page.vars.get("CONF"), dict):
        page.legacy["confidence_labels"] = page.vars["CONF"]
    for key in ("rn", "conf", "v1m"):
        if key in d:
            page.legacy["ref_names" if key == "rn" else f"page_{key}"] = d[key]
    for key, value in page.vars.items():
        if isinstance(value, list) and value and all(isinstance(x, list) and len(x) == 2 and all(isinstance(y, str) for y in x) for x in value):
            if key in ("ZS", "MS"):
                for k, label in value:
                    page.names.setdefault(k, label)
    page.bindings = discover_bindings(page)


def rows_page(page: Page, scores: dict[str, Any]) -> None:
    v = page.vars
    who = v.get("WHO", {})
    pairs = [("m", who.get("m", ["", page.name])[1])] + [(k, who[k][1]) for k in who if k != "m"]
    set_lanes(page, pairs, scores, "m")
    keys = [k for k, _ in pairs]
    categories(page, v.get("CATS", []), v.get("CAT_SHORT"))
    mapped = {"cat", "f", "kd"}
    page.rows = [make_row(page, r, keys, scored=r.get("k") != "none", beyond=r.get("k") == "none", mapped=mapped,
                          baseline_note=str(r.get("kd") or ""), sources=[], confidence="")
                 for r in v.get("ROWS", [])]
    usources = v.get("USOURCES") or []
    for i, item in enumerate(usources, 1):
        name, url, note = (list(item) + ["", "", ""])[:3]
        tag = f"U{i}"
        page.sources[tag] = {"tag": tag, "title": page.fix(name), "publisher": "", "date_read": "", "url": url, "kind": "",
                             "note": page.fix(note)}
    page.legacy["baseline_availability"] = {"yes": "Yes", "pro": "Pro or cloud", "none": "Not a baseline feature"}
    page.bindings = {k: val for k, val in discover_bindings(page).items() if k != "usrc"}


def hub_page(page: Page, scores: dict[str, Any]) -> None:
    d = page.data
    names = page.vars.get("NAME", {})
    keys = list(page.vars.get("K", []))
    set_lanes(page, [(k, names.get(k, k)) for k in keys], scores, "fh")
    categories(page, d.get("cats", []), None)
    by_url: dict[str, str] = {}
    for i, s in enumerate(d.get("src", []), 1):
        tag = f"S{i:03d}"
        used = [w for w in s.get("w", []) if w]
        page.sources[tag] = {"tag": tag, "title": page.fix(s.get("t") or s.get("u") or ""), "publisher": "",
                             "date_read": "", "url": s.get("u", ""),
                             "kind": "independent" if "Independent" in used else "vendor",
                             "note": f"Cited for {join_and(used)}" if used else ""}
        by_url.setdefault(s.get("u", ""), tag)
    rows = []
    for r in d.get("rows", []):
        gh = r.get("gh") or {}
        refs = [x.get("url") for x in (gh.get("p"), gh.get("i")) if isinstance(x, dict)]
        tags = [by_url[u] for u in refs if u in by_url]
        rows.append(make_row(page, r, keys, scored=bool(r.get("scored")), beyond=not r.get("scored"), mapped={"cat", "f", "scored"},
                             baseline_note=str(gh.get("note") or ""), sources=tags, confidence=str(gh.get("tier") or ""),
                             cell_names={"fh": ("files",), "gl": ("url",), "gt": ("url",), "fj": ("url",)}))
    page.rows = rows
    for key in ("sc", "ghc", "tiers", "notes"):
        if key in d:
            page.legacy[f"page_{key}"] = d[key]
    page.bindings = {"facts": d.get("facts", []), "imp": d.get("imp", [])}


def web_page(page: Page, scores: dict[str, Any]) -> None:
    d = page.data
    lanes = d.get("lanes", [])
    set_lanes(page, [(lane[0], lane[1]) for lane in lanes], scores, "m")
    keys = [lane[0] for lane in lanes]
    categories(page, d.get("cats", []), d.get("short"))
    source_entries(page, d.get("src", {}))
    mapped = {"cat", "f", "src", "conf", "kn", "added"}
    page.rows = [make_row(page, r, keys, scored=True, beyond=False, mapped=mapped,
                          added_in=str(r["added"]) if isinstance(r.get("added"), str) else None,
                          cell_names={"m": ("note",), **{k: ("sources", "status") for k in keys[1:]}})
                 for r in d.get("rows", [])]
    page.legacy["confidence_labels"] = page.vars.get("CONF", {})
    page.legacy["status_labels"] = page.vars.get("RAW", {})
    page.legacy["lane_notes"] = {lane[0]: lane[4] for lane in lanes if len(lane) > 4 and lane[4]}
    for key in ("version", "prev", "closedNote"):
        if key in d:
            page.legacy[f"page_{key}"] = d[key]
    page.bindings = {"cx": d.get("changes", []), "hx": d.get("history", []), "ex3": d.get("platform", []),
                     "facts": d.get("claims", []), "imp-done": d.get("closed", [])}


def wav_page(page: Page, scores: dict[str, Any]) -> None:
    d = page.data
    products = d.get("products", [])
    set_lanes(page, [(p["k"], p["name"]) for p in products], scores, "m")
    keys = [p["k"] for p in products]
    categories(page, d.get("cats", []), d.get("short"))
    source_entries(page, d.get("src", {}))
    code = set(d.get("code", []))
    kinds = {t: s.get("kind") for t, s in d.get("src", {}).items()}

    def tier(key: str, cell: list[Any]) -> str | None:
        src = cell[2] if len(cell) > 2 and isinstance(cell[2], list) else []
        if not src:
            return "code" if key in code else None
        v = i = c = False
        for s in src:
            kind = kinds.get(s)
            if kind == "vendor":
                v = True
            elif kind == "code":
                c = True
            else:
                i = True
        return "code" if c else "two" if v and i else "vendor" if v else "single"

    def field_tier(r: dict[str, Any]) -> str:
        best = None
        for key in keys[1:]:
            cell = r.get(key) or ["none"]
            if cell[0] == "none":
                continue
            t = tier(key, cell)
            if t in ("code", "two"):
                best = "two"
            elif t == "vendor" and best != "two":
                best = "vendor"
            elif t == "single" and not best:
                best = "single"
        return best or "single"

    page.rows = [make_row(page, r, keys, scored=not r.get("dist"), beyond=False, mapped={"cat", "f", "dist"},
                          baseline_note="", sources=[], confidence=field_tier(r))
                 for r in d.get("rows", [])]
    page.legacy["confidence_labels"] = page.vars.get("CONF", {})
    page.legacy["tier_labels"] = page.vars.get("TIER", {})
    page.legacy["code_traced"] = d.get("code", [])
    page.legacy["code_sources"] = d.get("codesrc", {})
    page.bindings = {k: v for k, v in discover_bindings(page).items() if k not in ("implists", "leadtables")}


ADAPTERS = {"cut": rows_page, "surface": rows_page, "hub": hub_page, "web": web_page, "wav": wav_page}


def adapt(legacy_id: str, product: str, name: str, html: str, scores: dict[str, Any]) -> Page:
    page = open_page(legacy_id, product, name, html)
    ADAPTERS.get(legacy_id, d_page)(page, scores)
    for lane in page.lanes:
        page.names.setdefault(lane["key"], lane["name"])
    page.tested_version = who_version(page)
    if page.tested_version is None:
        found = _VERSION.search(str(scores.get("h1") or ""))
        page.tested_version = found.group(1) if found else None
    return page
