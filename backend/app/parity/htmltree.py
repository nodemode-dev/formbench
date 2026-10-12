import re
from collections.abc import Callable, Iterator
from html.parser import HTMLParser

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
RAW = {"script", "style", "textarea", "template"}
BLOCK = {"p", "div", "section", "li", "ul", "ol", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "h1", "h2", "h3", "h4",
         "h5", "h6", "header", "footer", "details", "summary", "blockquote", "pre", "figure", "figcaption", "dl", "dt", "dd",
         "article", "nav", "main", "aside", "form", "fieldset", "hr", "caption"}
_SCOPES = {"li": ("li", {"ul", "ol"}), "td": ("td th", {"tr", "table"}), "th": ("td th", {"tr", "table"}),
           "tr": ("tr", {"table", "thead", "tbody", "tfoot"}), "dt": ("dt dd", {"dl"}), "dd": ("dt dd", {"dl"}),
           "thead": ("thead tbody tfoot", {"table"}), "tbody": ("thead tbody tfoot", {"table"}), "tfoot": ("thead tbody tfoot", {"table"})}
_SPACE = re.compile(r"[ \t\r\f\v ]+")


class Node:
    __slots__ = ("tag", "attrs", "children", "parent")

    def __init__(self, tag: str, attrs: dict[str, str], parent: "Node | None" = None):
        self.tag = tag
        self.attrs = attrs
        self.children: list[Node | str] = []
        self.parent = parent

    @property
    def id(self) -> str:
        return self.attrs.get("id", "")

    @property
    def classes(self) -> set[str]:
        return set(self.attrs.get("class", "").split())

    def has_class(self, name: str) -> bool:
        return name in self.classes

    def elements(self) -> list["Node"]:
        return [c for c in self.children if isinstance(c, Node)]

    def walk(self) -> Iterator["Node"]:
        for child in self.children:
            if isinstance(child, Node):
                yield child
                yield from child.walk()

    def find(self, test: Callable[["Node"], bool]) -> "Node | None":
        return next((n for n in self.walk() if test(n)), None)

    def find_all(self, test: Callable[["Node"], bool]) -> list["Node"]:
        return [n for n in self.walk() if test(n)]

    def by_id(self, ident: str) -> "Node | None":
        return self.find(lambda n: n.id == ident)

    def tagged(self, *tags: str) -> list["Node"]:
        return self.find_all(lambda n: n.tag in tags)

    def text(self, skip: Callable[["Node"], bool] | None = None) -> str:
        parts: list[str] = []
        self._text(parts, skip)
        return clean("".join(parts))

    def _text(self, parts: list[str], skip: Callable[["Node"], bool] | None) -> None:
        for child in self.children:
            if isinstance(child, str):
                parts.append(child.replace("\n", " "))
            elif child.tag in RAW or (skip is not None and skip(child)):
                continue
            elif child.tag == "br":
                parts.append("\n")
            else:
                block = child.tag in BLOCK
                if block:
                    parts.append("\n")
                child._text(parts, skip)
                if block:
                    parts.append("\n")


class _Builder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", {})
        self.cur = self.root

    def _close_to(self, node: Node) -> None:
        self.cur = node.parent or self.root

    def _implicit(self, tag: str) -> None:
        scope = _SCOPES.get(tag)
        if scope is not None:
            names, stops = scope
            node = self.cur
            while node is not self.root and node.tag not in stops:
                if node.tag in names.split():
                    self._close_to(node)
                    return
                node = node.parent or self.root
        if tag in BLOCK:
            node = self.cur
            while node is not self.root and node.tag not in BLOCK:
                node = node.parent or self.root
            if node.tag == "p":
                self._close_to(node)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._implicit(tag)
        el = Node(tag, {k: (v or "") for k, v in attrs}, self.cur)
        self.cur.children.append(el)
        if tag not in VOID:
            self.cur = el

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self._implicit(tag)
        self.cur.children.append(Node(tag, {k: (v or "") for k, v in attrs}, self.cur))

    def handle_endtag(self, tag: str) -> None:
        node = self.cur
        while node is not self.root and node.tag != tag:
            node = node.parent or self.root
        if node is not self.root:
            self._close_to(node)

    def handle_data(self, data: str) -> None:
        if data:
            self.cur.children.append(data)


def parse(html: str) -> Node:
    builder = _Builder()
    builder.feed(html)
    builder.close()
    return builder.root


def clean(text: str) -> str:
    lines = [_SPACE.sub(" ", line).strip() for line in text.split("\n")]
    return " ".join(line for line in lines if line)


def strip_tags(html: str) -> str:
    return parse(html).text()
