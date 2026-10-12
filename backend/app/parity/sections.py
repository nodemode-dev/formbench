import re
from typing import Any

from app.parity import htmltree
from app.parity.htmltree import Node
from app.parity.pages import Page

PRIORITY = {"done": "Closed", "high": "High", "med": "Medium", "low": "Low"}
_PRI_ORDER = {"done": 0, "high": 1, "med": 2, "low": 3}
SKIP_CLASSES = {"tl", "ctrl", "seg-ctl", "count", "imp-summary", "beyond-sum", "legend", "tlkey", "score", "refsc", "lane",
                "cols", "fa-eyebrow", "thead", "sw", "moved", "ns"}
SKIP_TAGS = {"script", "style", "head", "title", "button", "svg", "nav", "link", "meta", "input", "select", "form"}
META_CLASSES = {"flag", "where", "files", "why", "plan", "tier"}
_STRIP = {"where", "files"}
_LEADING_DOT = re.compile(r"^[\s·:,;.\-]+")


def _text(node: Node | None, page: Page, skip_meta: bool = False) -> str:
    if node is None:
        return ""
    skip = (lambda n: bool(n.classes & META_CLASSES)) if skip_meta else None
    raw = node.text(skip)
    return raw if node.has_class("where") else page.fix(raw)


def cell_text(value: Any, page: Page) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return page.fix(htmltree.strip_tags(value) if "<" in value else value)
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, list):
        parts = [cell_text(v, page) for v in value]
        if len(parts) == 2 and parts[1].lower().startswith(parts[0].lower()):
            return parts[1]
        return " · ".join(p for p in parts if p)
    if isinstance(value, dict):
        return " · ".join(f"{k}: {cell_text(v, page)}" for k, v in value.items() if v not in (None, "", []))
    return str(value)


def _meta(*parts: str) -> str:
    return " · ".join(p for p in parts if p)


class Builder:
    def __init__(self, page: Page, baseline: str):
        self.page = page
        self.baseline = baseline
        self.out: list[dict[str, Any]] = []
        self.ids: set[str] = set()
        self.sid = "overview"
        self.title = "About this comparison"
        self.sub: str | None = None
        self.paras: list[str] = []
        self.count = 0
        self.vp = page.vars.get("VP") if isinstance(page.vars.get("VP"), dict) else page.data.get("vp") if isinstance(page.data.get("vp"), dict) else {}

    def current_title(self) -> str:
        return f"{self.title} · {self.sub}" if self.sub and self.sub != self.title else self.title

    def new_id(self, hint: str | None) -> str:
        base = self.sid if not self.count else f"{self.sid}-{hint or self.count}"
        ident, n = base, 2
        while ident in self.ids:
            ident = f"{base}-{n}"
            n += 1
        self.ids.add(ident)
        self.count += 1
        return ident

    def emit(self, shape: str, *, title: str | None = None, hint: str | None = None, **payload: Any) -> None:
        items = payload.get("items")
        rows = payload.get("rows")
        if shape in ("cards", "list") and not items:
            return
        if shape == "table" and not rows:
            return
        if shape == "text" and not payload.get("text"):
            return
        section: dict[str, Any] = {"id": self.new_id(hint), "title": title or self.current_title(), "shape": shape}
        section.update({k: v for k, v in payload.items() if v is not None})
        self.out.append(section)

    def flush(self) -> None:
        if self.paras:
            self.emit("text", text="\n\n".join(self.paras))
            self.paras = []

    def run(self, root: Node) -> list[dict[str, Any]]:
        self.visit(root)
        self.flush()
        return self.out

    def skip(self, node: Node) -> bool:
        return node.tag in SKIP_TAGS or bool(node.classes & SKIP_CLASSES) or node.attrs.get("role") == "img"

    def visit(self, node: Node) -> None:
        for child in node.children:
            if isinstance(child, str):
                if node.tag in ("div", "section", "header", "article", "details") and child.strip() and len(child.strip()) > 2:
                    self.paras.append(self.page.fix(htmltree.clean(child)))
                continue
            self.visit_element(child)

    def visit_element(self, node: Node) -> None:
        if self.skip(node):
            return
        tag, ident = node.tag, node.id
        if ident and ident in self.page.bindings:
            self.flush()
            self.bound(ident, node, self.page.bindings[ident])
            return
        if tag == "h1":
            return
        if tag == "section":
            self.flush()
            self.sid = ident or f"part{len(self.out) + 1}"
            self.count = 0
            self.sub = None
            self.visit(node)
            self.flush()
            return
        if tag == "h2":
            self.flush()
            self.title = _text(node, self.page)
            self.sub = None
            return
        if tag in ("h3", "h4", "summary"):
            self.flush()
            self.sub = _text(node, self.page)
            return
        if tag == "footer":
            self.flush()
            self.sid, self.count, self.sub = "colophon", 0, None
            self.emit("text", title="Compiled", text=_text(node, self.page))
            return
        if node.has_class("who"):
            self.flush()
            self.who(node)
            return
        if node.has_class("verdict"):
            self.flush()
            self.verdict(node)
            return
        if node.has_class("facts"):
            self.flush()
            self.facts(node)
            return
        if node.has_class("rows"):
            self.flush()
            self.static_rows(node)
            return
        if tag in ("ul", "ol"):
            self.flush()
            self.static_list(node)
            return
        if tag == "table":
            self.flush()
            self.static_table(node)
            return
        if tag == "p":
            text = _text(node, self.page)
            if text:
                self.paras.append(text)
            return
        self.visit(node)

    def who(self, node: Node) -> None:
        items = []
        for span in node.find_all(lambda n: n.tag == "span" and n.parent is node):
            head = span.find(lambda n: n.tag == "b")
            heading = _text(head, self.page)
            body = _text(span, self.page)
            if heading and body.startswith(heading):
                body = _LEADING_DOT.sub("", body[len(heading):])
            if heading or body:
                items.append({"heading": heading, "body": body})
        self.emit("list", title="Builds compared", hint="builds", items=items)

    def verdict(self, node: Node) -> None:
        items = []
        for card in node.find_all(lambda n: n.has_class("vc")):
            heading = _text(card.find(lambda n: n.tag == "h3"), self.page)
            paras = []
            for p in card.find_all(lambda n: n.tag == "p"):
                key = p.id[3:] if p.id.startswith("vp-") else None
                text = self.page.fix(str(self.vp.get(key, ""))) if key else _text(p, self.page)
                if text:
                    paras.append(text)
            if heading or paras:
                items.append({"heading": heading, "body": "\n\n".join(paras)})
        self.emit("cards", title="Verdict", hint="verdict", items=items)

    def facts(self, node: Node) -> None:
        items = []
        for card in node.find_all(lambda n: n.has_class("fact")):
            heading = _text(card.find(lambda n: n.tag in ("h3", "h4")), self.page)
            body = "\n\n".join(t for t in (_text(p, self.page, skip_meta=True) for p in card.find_all(lambda n: n.tag == "p")) if t)
            meta = _meta(*(_text(m, self.page) for m in card.find_all(lambda n: bool(n.classes & META_CLASSES))))
            if heading or body:
                items.append({"heading": heading, "body": body, **({"meta": meta} if meta else {})})
        self.emit("cards", items=items, hint=node.id or None)

    def static_rows(self, node: Node) -> None:
        records = []
        for r in node.find_all(lambda n: n.has_class("r")):
            head = r.find(lambda n: n.has_class("t"))
            values = []
            for v in r.find_all(lambda n: n.has_class("v")):
                label_node = v.find(lambda n: n.tag == "b")
                label = _text(label_node, self.page)
                body = _text(v, self.page)
                if label and body.startswith(label):
                    body = body[len(label):].strip()
                values.append((label, body))
            records.append((_text(head, self.page), values))
        if not records:
            return
        labels = [label for label, _ in records[0][1]]
        if all([label for label, _ in rec[1]] == labels for rec in records):
            self.emit("table", columns=["Area", *labels], rows=[[t, *[b for _, b in vals]] for t, vals in records], hint=node.id or None)
        else:
            items = [{"heading": t, "body": "\n\n".join(f"{label}: {b}" if label else b for label, b in vals)} for t, vals in records]
            self.emit("cards", items=items, hint=node.id or None)

    def static_list(self, node: Node) -> None:
        items = []
        for li in node.elements():
            if li.tag != "li":
                continue
            if li.has_class("imp") or li.find(lambda n: n.tag in ("h4", "h3")) is not None:
                heading = _text(li.find(lambda n: n.tag in ("h4", "h3")), self.page)
                body = "\n\n".join(t for t in (_text(p, self.page, skip_meta=True) for p in li.find_all(lambda n: n.tag == "p")) if t)
                pri = li.find(lambda n: n.has_class("pri"))
                meta = _meta(_text(pri, self.page), *(_text(m, self.page) for m in li.find_all(lambda n: bool(n.classes & META_CLASSES))))
                items.append({"heading": heading, "body": body, **({"meta": meta} if meta else {})})
                continue
            first = next((c for c in li.children if not (isinstance(c, str) and not c.strip())), None)
            text = _text(li, self.page)
            if isinstance(first, Node) and first.tag in ("b", "strong"):
                heading = _text(first, self.page)
                body = _LEADING_DOT.sub("", text[len(heading):]) if text.startswith(heading) else text
                items.append({"heading": heading, "body": body})
            elif text:
                items.append({"body": text})
        self.emit("list", items=items, hint=node.id or None)

    def static_table(self, node: Node) -> None:
        columns = [_text(th, self.page) for th in node.find_all(lambda n: n.tag == "th" and n.parent is not None and n.parent.parent is not None and n.parent.parent.tag == "thead")]
        rows = []
        for body in node.find_all(lambda n: n.tag == "tbody"):
            if body.id:
                continue
            for tr in body.elements():
                if tr.tag != "tr":
                    continue
                cells = [_text(td, self.page) for td in tr.elements() if td.tag in ("td", "th")]
                if any(cells):
                    rows.append(cells)
        self.emit("table", columns=columns or None, rows=rows, hint=node.id or None)

    def container_columns(self, node: Node) -> list[str] | None:
        table = node
        while table is not None and table.tag != "table":
            table = table.parent
        if table is None:
            return None
        head = table.find(lambda n: n.tag == "thead")
        if head is None:
            return None
        cols = [_text(th, self.page) for th in head.find_all(lambda n: n.tag == "th")]
        return cols if any(cols) else None

    def bound(self, ident: str, node: Node, value: Any) -> None:
        if isinstance(value, dict) and "sections" in value:
            for part in value["sections"]:
                self.sub = part.get("subtitle", self.sub)
                self.emit(part.get("shape", "table"), title=part.get("title"), hint=part.get("hint", ident),
                          **{k: v for k, v in part.items() if k not in ("shape", "title", "hint", "subtitle")})
            return
        if isinstance(value, dict):
            shape = value.get("shape") or ("table" if "rows" in value else "cards")
            self.emit(shape, hint=ident, **{k: v for k, v in value.items() if k != "shape"})
            return
        if not isinstance(value, list) or not value:
            return
        if node.tag in ("tbody", "table", "tr") or node.has_class("rows"):
            self.table_from(ident, node, value)
        elif node.tag in ("ul", "ol"):
            self.list_from(ident, value)
        else:
            self.cards_from(ident, value)

    def table_from(self, ident: str, node: Node, value: list[Any]) -> None:
        if all(isinstance(v, dict) for v in value):
            keys = [k for k in value[0] if k != "t"]
            if "v" in keys and isinstance(value[0].get("v"), dict):
                lane_keys = [lane["key"] for lane in self.page.lanes]
                columns = ["Area", *(self.page.lane_name(k) for k in lane_keys)]
                rows = [[cell_text(v.get("t"), self.page), *(cell_text((v.get("v") or {}).get(k), self.page) for k in lane_keys)] for v in value]
            else:
                columns = ["Area", *(self.page.lane_name(k) if k not in ("n", "k") else self.baseline for k in keys)]
                rows = [[cell_text(v.get("t"), self.page), *(cell_text(v.get(k), self.page) for k in keys)] for v in value]
            self.emit("table", columns=columns, rows=rows, hint=ident)
            return
        rows = [[cell_text(c, self.page) for c in (v if isinstance(v, list) else [v])] for v in value]
        columns = self.container_columns(node)
        width = max(len(r) for r in rows)
        if columns is not None:
            width = len(columns)
        rows = [(r + [""] * width)[:width] for r in rows]
        self.emit("table", columns=columns or [""] * width, rows=rows, hint=ident)

    def list_from(self, ident: str, value: list[Any]) -> None:
        items = []
        records = value
        if all(isinstance(v, dict) and "pri" in v for v in value):
            records = sorted(value, key=lambda v: _PRI_ORDER.get(v.get("pri"), 9))
        for v in records:
            if isinstance(v, dict):
                pri = PRIORITY.get(str(v.get("pri")), "")
                where = str(v.get("w") or "")
                items.append({"heading": cell_text(v.get("h"), self.page), "body": cell_text(v.get("p"), self.page),
                              **({"meta": _meta(pri, where)} if pri or where else {})})
            elif isinstance(v, list) and v and v[0] in PRIORITY:
                pri, heading, body = PRIORITY[v[0]], cell_text(v[1] if len(v) > 1 else "", self.page), cell_text(v[2] if len(v) > 2 else "", self.page)
                why = cell_text(v[3], self.page) if len(v) > 3 else ""
                where = str(v[4]) if len(v) > 4 and v[4] else ""
                items.append({"heading": heading, "body": body + (f"\n\nWhy: {why}" if why else ""), "meta": _meta(pri, where)})
            elif isinstance(v, list):
                items.append({"heading": cell_text(v[0], self.page), "body": cell_text(v[1] if len(v) > 1 else "", self.page),
                              **({"meta": cell_text(v[2:], self.page)} if len(v) > 2 and v[2] else {})})
            else:
                items.append({"body": cell_text(v, self.page)})
        self.emit("list", items=items, hint=ident)

    def cards_from(self, ident: str, value: list[Any]) -> None:
        items = []
        for v in value:
            if isinstance(v, dict):
                meta = v.get("f")
                if not meta and isinstance(v.get("s"), list) and v["s"]:
                    meta = "Sources: " + ", ".join(str(s) for s in v["s"])
                items.append({"heading": cell_text(v.get("h"), self.page), "body": cell_text(v.get("p"), self.page),
                              **({"meta": cell_text(meta, self.page)} if meta else {})})
            elif isinstance(v, list):
                meta = v[2] if len(v) > 2 else None
                if isinstance(meta, list):
                    meta = ("Sources: " + ", ".join(str(s) for s in meta)) if meta else None
                items.append({"heading": cell_text(v[0], self.page), "body": cell_text(v[1] if len(v) > 1 else "", self.page),
                              **({"meta": cell_text(meta, self.page)} if meta else {})})
        self.emit("cards", items=items, hint=ident)


def build(page: Page, baseline: str) -> list[dict[str, Any]]:
    return Builder(page, baseline).run(page.tree)
