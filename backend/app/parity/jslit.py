import json
import re
from typing import Any

_WS = re.compile(r"(?:\s+|//[^\n]*|/\*.*?\*/)+", re.S)
_IDENT = re.compile(r"[A-Za-z_$][\w$]*")
_NUM = re.compile(r"[-+]?(?:0[xX][0-9a-fA-F]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][-+]?\d+)?)")
_DECL = re.compile(r"(?<![\w$.])(?:var|let|const)\s+")
_SCRIPT = re.compile(r"<script\b[^>]*>(.*?)</script>", re.S | re.I)
_ESC = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}
_WORDS = {"true": True, "false": False, "null": None, "undefined": None}
_JSON = json.JSONDecoder()


class JSLiteralError(ValueError):
    pass


class _Parser:
    def __init__(self, text: str, pos: int = 0):
        self.s = text
        self.i = pos

    def ws(self) -> None:
        m = _WS.match(self.s, self.i)
        if m:
            self.i = m.end()

    def peek(self) -> str:
        return self.s[self.i:self.i + 1]

    def fail(self, what: str) -> JSLiteralError:
        return JSLiteralError(f"{what} at offset {self.i}: {self.s[self.i:self.i + 40]!r}")

    def value(self) -> Any:
        self.ws()
        c = self.peek()
        if c in "{[":
            try:
                found, end = _JSON.raw_decode(self.s, self.i)
            except ValueError:
                return self.obj() if c == "{" else self.arr()
            self.i = end
            return found
        if c in "\"'`":
            return self.concat(self.string())
        m = _NUM.match(self.s, self.i)
        if m and m.group(0) not in "+-":
            self.i = m.end()
            text = m.group(0).replace("_", "")
            if text.lstrip("+-").lower().startswith("0x"):
                return int(text, 16)
            if re.fullmatch(r"[-+]?\d+", text):
                return int(text)
            return float(text)
        m = _IDENT.match(self.s, self.i)
        if m and m.group(0) in _WORDS:
            self.i = m.end()
            return _WORDS[m.group(0)]
        if c == "!" and self.s[self.i + 1:self.i + 2] in "01":
            self.i += 2
            return self.s[self.i - 1] == "0"
        raise self.fail("expected a literal")

    def concat(self, text: str) -> str:
        while True:
            save = self.i
            self.ws()
            if self.peek() != "+":
                self.i = save
                return text
            self.i += 1
            self.ws()
            if self.peek() not in "\"'`":
                self.i = save
                return text
            text += self.string()

    def string(self) -> str:
        quote = self.s[self.i]
        self.i += 1
        out: list[str] = []
        s = self.s
        while True:
            if self.i >= len(s):
                raise self.fail("unterminated string")
            c = s[self.i]
            if c == quote:
                self.i += 1
                return "".join(out)
            if c == "\\":
                self.i += 1
                e = s[self.i:self.i + 1]
                if e == "u":
                    if s[self.i + 1:self.i + 2] == "{":
                        close = s.index("}", self.i)
                        out.append(chr(int(s[self.i + 2:close], 16)))
                        self.i = close + 1
                        continue
                    code = int(s[self.i + 1:self.i + 5], 16)
                    self.i += 5
                    if 0xD800 <= code < 0xDC00 and s[self.i:self.i + 2] == "\\u":
                        low = int(s[self.i + 2:self.i + 6], 16)
                        if 0xDC00 <= low < 0xE000:
                            code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00)
                            self.i += 6
                    out.append(chr(code))
                    continue
                if e == "x":
                    out.append(chr(int(s[self.i + 1:self.i + 3], 16)))
                    self.i += 3
                    continue
                if e == "\r" and s[self.i + 1:self.i + 2] == "\n":
                    self.i += 2
                    continue
                if e in "\n  ":
                    self.i += 1
                    continue
                out.append(_ESC.get(e, e))
                self.i += 1
                continue
            if quote == "`" and c == "$" and s[self.i + 1:self.i + 2] == "{":
                raise self.fail("template substitution")
            out.append(c)
            self.i += 1

    def key(self) -> str:
        self.ws()
        c = self.peek()
        if c in "\"'":
            return self.string()
        m = _IDENT.match(self.s, self.i)
        if m:
            self.i = m.end()
            return m.group(0)
        m = _NUM.match(self.s, self.i)
        if m:
            self.i = m.end()
            return m.group(0)
        raise self.fail("expected a key")

    def obj(self) -> dict:
        self.i += 1
        out: dict[str, Any] = {}
        while True:
            self.ws()
            if self.peek() == "}":
                self.i += 1
                return out
            k = self.key()
            self.ws()
            if self.peek() != ":":
                raise self.fail("expected :")
            self.i += 1
            out[k] = self.value()
            self.ws()
            c = self.peek()
            if c == ",":
                self.i += 1
            elif c != "}":
                raise self.fail("expected , or }")

    def arr(self) -> list:
        self.i += 1
        out: list[Any] = []
        while True:
            self.ws()
            if self.peek() == "]":
                self.i += 1
                return out
            if self.peek() == ",":
                out.append(None)
                self.i += 1
                continue
            out.append(self.value())
            self.ws()
            c = self.peek()
            if c == ",":
                self.i += 1
            elif c != "]":
                raise self.fail("expected , or ]")


def parse(text: str, pos: int = 0) -> tuple[Any, int]:
    p = _Parser(text, pos)
    found = p.value()
    return found, p.i


def literal(text: str) -> Any:
    found, end = parse(text)
    rest = _WS.match(text, end)
    end = rest.end() if rest else end
    if text[end:].strip(" ;"):
        raise JSLiteralError(f"trailing text after literal: {text[end:end + 40]!r}")
    return found


def _skip_expr(s: str, i: int) -> int:
    depth = 0
    while i < len(s):
        c = s[i]
        if c in "\"'`":
            q = c
            i += 1
            while i < len(s) and s[i] != q:
                i += 2 if s[i] == "\\" else 1
        elif c in "([{":
            depth += 1
        elif c in ")]}":
            if depth == 0:
                return i
            depth -= 1
        elif c in ",;\n" and depth == 0:
            return i
        i += 1
    return i


def declarations(script: str) -> dict[str, list[Any]]:
    out: dict[str, list[Any]] = {}
    for m in _DECL.finditer(script):
        p = _Parser(script, m.end())
        while True:
            p.ws()
            name = _IDENT.match(script, p.i)
            if not name:
                break
            p.i = name.end()
            p.ws()
            if p.peek() != "=" or script[p.i:p.i + 2] in ("==", "=>"):
                break
            p.i += 1
            start = p.i
            try:
                found = p.value()
                after = p.i
                p.ws()
                if p.peek() in (",", ";", "}", ")", "") or "\n" in script[after:p.i]:
                    out.setdefault(name.group(0), []).append(found)
                else:
                    p.i = _skip_expr(script, start)
            except (JSLiteralError, ValueError, IndexError):
                p.i = _skip_expr(script, start)
            p.ws()
            if p.peek() != ",":
                break
            p.i += 1
    return out


def scripts(html: str) -> list[str]:
    return [m.group(1) for m in _SCRIPT.finditer(html)]


def page_vars(html: str) -> dict[str, Any]:
    found: dict[str, Any] = {}
    for body in scripts(html):
        for name, values in declarations(body).items():
            found.setdefault(name, values[0])
    return found
