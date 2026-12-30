import json
import re
import secrets
import zlib
from pathlib import Path

PREFIX = b"/__formbench/"
SCRIPT_PATH = PREFIX + b"guide.js"
SCRIPT_FILE = Path(__file__).resolve().parents[1] / "stage" / "guide.js"
HEAD_LIMIT = 65536
BODY_LIMIT = 65536
OWN = (b"if-none-match", b"if-modified-since", b"if-range", b"range", b"accept-encoding")
STALE = (b"etag", b"last-modified", b"cache-control", b"expires", b"accept-ranges")
COMMENT = re.compile(rb"<!--.*?-->", re.DOTALL)
OPENING = re.compile(rb"<[!?/]?[a-zA-Z](?:\"[^\"]*\"|'[^']*'|[^'\">])*>")
NAMED = re.compile(r"^/api/commands/([A-Za-z][\w.:-]{0,120})$")
CARRIED = re.compile(r"^/api/(?:commands/run|command|rpc|tools/call)$")
NOT_COMMANDS = {"run", "catalogue", "catalog", "state", "next", "result", "results", "bridge", "list", "status", "cancel"}
KEYS = ("command", "name", "method", "id", "tool")
FIRST_KEY = re.compile(r'^\s*\{\s*"(?:command|name|method|id|tool)"\s*:\s*"([A-Za-z][\w.:-]{0,120})"')
REFUSED = re.compile(rb'\{\s*"ok"\s*:\s*false\b')
RETIRED_WORKER = (b"self.addEventListener('install',()=>self.skipWaiting());"
                  b"self.addEventListener('activate',(e)=>e.waitUntil(self.registration.unregister()));")

Fields = list[tuple[bytes, bytes]]


def value_of(fields: Fields, name: bytes) -> bytes:
    return next((v for n, v in fields if n.lower() == name), b"")


def target_of(first: bytes) -> tuple[bytes, bytes]:
    parts = first.split(b" ")
    return (parts[0].upper(), parts[1]) if len(parts) >= 2 else (b"", b"")


def path_of(first: bytes) -> bytes:
    return target_of(first)[1].split(b"?", 1)[0]


def own_reply(first: bytes, fields: Fields) -> bytes:
    method, _ = target_of(first)
    path = path_of(first)
    status, body, extra = b"404 Not Found", b"", []
    if path == SCRIPT_PATH and method in (b"GET", b"HEAD"):
        try:
            status, body = b"200 OK", SCRIPT_FILE.read_bytes()
        except OSError:
            body = b""
    elif not path.startswith(PREFIX):
        if value_of(fields, b"service-worker").lower() != b"script":
            return b""
        status, body, extra = b"200 OK", RETIRED_WORKER, [b"Service-Worker-Allowed: /"]
    lines = [b"HTTP/1.1 " + status, b"Content-Type: text/javascript; charset=utf-8", b"Content-Length: %d" % len(body),
             b"Cache-Control: no-store", b"X-Content-Type-Options: nosniff", *extra, b"Connection: close"]
    return b"\r\n".join(lines) + b"\r\n\r\n" + (b"" if method == b"HEAD" else body)


def framed_by_us(first: bytes, fields: Fields, ours: frozenset[bytes], known: set[bytes]) -> bool:
    if target_of(first)[0] != b"GET":
        return False
    dest = value_of(fields, b"sec-fetch-dest").lower()
    if dest:
        if dest not in (b"iframe", b"frame"):
            return False
        return value_of(fields, b"sec-fetch-site").lower() != b"same-origin" or path_of(first) in known
    if b"text/html" not in value_of(fields, b"accept").lower():
        return False
    match = re.match(rb"https?://[^/?#]+", value_of(fields, b"referer").lower())
    own = b"http://" + value_of(fields, b"host").lower()
    return bool(match) and (match.group(0) in ours or (match.group(0) == own and path_of(first) in known))


def through(value: bytes, engine: int, relay: bytes) -> bytes:
    return re.sub(rb"(?i)^(?:https?:)?//(?:127\.0\.0\.1|localhost|\[::1\]):%d(?=[/?#]|$)" % engine, lambda _m: b"http://" + relay, value, count=1)


def asks_plain(fields: Fields) -> Fields:
    return [(n, v) for n, v in fields if n.lower() not in OWN] + [(b"Accept-Encoding", b"identity")]


def place(data: bytes, final: bool) -> int | None:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return -1
    at = 3 if data[:3] == b"\xef\xbb\xbf" else 0
    while True:
        while at < len(data) and data[at:at + 1].isspace():
            at += 1
        rest = data[at:]
        if rest.startswith(b"<!--"):
            match = COMMENT.match(rest)
        elif len(rest) >= 4 or final:
            match = OPENING.match(rest)
            name = re.match(rb"<[!?]?([a-zA-Z]+)[\s>/]", rest)
            if name is None and rest.startswith(b"<") and not final and len(rest) < 64:
                return None
            word = name.group(1).lower() if name else b""
            if word not in (b"doctype", b"html", b"head", b"xml"):
                return at
            if match and word == b"head" and not rest.startswith(b"<!"):
                return at + match.end()
        else:
            match = None
        if match is None:
            return at if final or len(data) >= HEAD_LIMIT else None
        at += match.end()


def looks_html(data: bytes) -> bool:
    text = data[3:] if data[:3] == b"\xef\xbb\xbf" else data
    return bool(re.match(rb"(?i)\s*(?:<!--.*?-->\s*)*<(?:!doctype html|html|head|body|script|title|meta)\b", text[:2048], re.DOTALL))


def _directives(policy: str) -> list[list[str]]:
    return [part.split() for part in policy.split(";") if part.strip()]


def _governing(parts: list[list[str]]) -> list[str] | None:
    for name in ("script-src-elem", "script-src", "default-src"):
        for words in parts:
            if words[0].lower() == name:
                return words
    return None


def admit(policies: list[str], url: str) -> tuple[list[str], str] | None:
    parsed = [_directives(p) for p in policies]
    nonce = ""
    for parts in parsed:
        if any(w[0].lower() == "sandbox" and "allow-scripts" not in [x.lower() for x in w[1:]] for w in parts):
            return None
        for word in _governing(parts) or []:
            match = re.match(r"(?i)'nonce-([A-Za-z0-9+/_=-]+)'$", word)
            nonce = nonce or (match.group(1) if match else "")
    used = ""
    for parts in parsed:
        rule = _governing(parts)
        if rule is None:
            continue
        low = [w.lower() for w in rule[1:]]
        if "'strict-dynamic'" in low:
            nonce = nonce or secrets.token_urlsafe(18)
            used = nonce
            if "'nonce-%s'" % nonce not in rule:
                rule.append("'nonce-%s'" % nonce)
        elif "'self'" not in low and url not in rule:
            rule[1:] = [w for w in rule[1:] if w.lower() != "'none'"] + [url]
    return ["; ".join(" ".join(words) for words in parts) for parts in parsed], used


def tag(nonce: str, bridge: bool = False) -> bytes:
    extra = (' nonce="%s"' % nonce if nonce else "") + (" data-bridge" if bridge else "")
    return ('<script src="%s"%s></script>' % (SCRIPT_PATH.decode(), extra)).encode("ascii")


class Chunks:
    def __init__(self) -> None:
        self.data = b""
        self.left = 0
        self.ended = False

    def feed(self, data: bytes) -> bytes:
        self.data += data
        out = b""
        while self.data and not self.ended:
            if self.left > 2:
                take = self.data[:self.left - 2]
                out += take
                self.left -= len(take)
                self.data = self.data[len(take):]
            elif self.left:
                drop = min(self.left, len(self.data))
                self.left -= drop
                self.data = self.data[drop:]
            else:
                line, sep, rest = self.data.partition(b"\r\n")
                if not sep:
                    break
                size = int(line.split(b";", 1)[0].strip() or b"0", 16)
                self.data = rest
                self.ended = size == 0
                self.left = size + 2 if size else 0
        return out


class Page:
    def __init__(self, fields: Fields, nonce: str, sniff: bool, bridge: bool = False) -> None:
        coding = value_of(fields, b"content-encoding").lower().strip()
        self.chunks = Chunks() if b"chunked" in value_of(fields, b"transfer-encoding").lower() else None
        self.zip = zlib.decompressobj(31) if coding in (b"gzip", b"x-gzip") else None
        self.tag = tag(nonce, bridge)
        self.sniff = sniff
        self.held: bytes | None = b""

    @staticmethod
    def readable(fields: Fields) -> bool:
        return value_of(fields, b"content-encoding").lower().strip() in (b"", b"identity", b"gzip", b"x-gzip")

    def feed(self, data: bytes, final: bool = False) -> bytes:
        if self.chunks:
            data = self.chunks.feed(data)
        if self.zip:
            data = self.zip.decompress(data) + (self.zip.flush() if final else b"")
        if self.held is None:
            return data
        self.held += data
        if self.sniff:
            if len(self.held) < 512 and not final:
                return b""
            self.sniff = False
            if not looks_html(self.held):
                out, self.held = self.held, None
                return out
        at = place(self.held, final)
        if at is None:
            return b""
        out = self.held if at < 0 or not self.held.strip() else self.held[:at] + self.tag + self.held[at:]
        self.held = None
        return out

    @property
    def ended(self) -> bool:
        return bool(self.chunks and self.chunks.ended)


def command_named(first: bytes) -> str | None:
    method, _ = target_of(first)
    if method != b"POST":
        return None
    path = path_of(first).decode("latin-1").replace("%2E", ".").replace("%3A", ":")
    if CARRIED.match(path):
        return ""
    match = NAMED.match(path)
    return match.group(1) if match and match.group(1) not in NOT_COMMANDS else None


def command_in(body: bytes) -> str:
    text = body.decode("utf-8", errors="replace")
    try:
        data = json.loads(text)
    except ValueError:
        match = FIRST_KEY.match(text)
        return match.group(1) if match else ""
    if not isinstance(data, dict):
        return ""
    for key in KEYS:
        value = data.get(key)
        if isinstance(value, str) and re.fullmatch(r"[A-Za-z][\w.:-]{0,120}", value):
            return value
    return ""


def answered_ok(first: bytes, start: bytes) -> bool:
    code = first.split(b" ")[1:2]
    return bool(code) and code[0].isdigit() and int(code[0]) < 400 and not REFUSED.search(start[:200])
