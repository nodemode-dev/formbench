import re
import socket
import socketserver
import threading
import zlib
from collections.abc import Callable

from app.core import config
from app.engine import stage_page

HEAD_MAX = 65536
WAIT = 10.0
CHUNK = 65536
ISOLATION = (b"cross-origin-opener-policy", b"cross-origin-embedder-policy", b"cross-origin-resource-policy")
DROPPED_UP = (b"connection", b"keep-alive", b"proxy-connection")
DROPPED_DOWN = (b"x-frame-options", b"connection", b"keep-alive")
FRAME_ANCESTORS = re.compile(rb"(?i)(^|;)\s*frame-ancestors[^;]*")


def ancestors() -> str:
    own = list(config.window_origins()) + ["http://127.0.0.1:%d" % config.PORT, "http://localhost:%d" % config.PORT]
    return "frame-ancestors 'self' " + " ".join(dict.fromkeys(o.rstrip("/") for o in own))


class _Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, port: int, engine: int, name: str = "127.0.0.1", product: str = "", bridge: bool = False) -> None:
        self.engine = engine
        self.bridge = bridge
        self.name = name
        self.product = product
        self.ancestors = ancestors().encode("ascii")
        self.ours = frozenset(self.ancestors.lower().split(b" ")[2:])
        self.known: set[bytes] = set()
        super().__init__(("127.0.0.1", port), _Handler)

    def upstream(self) -> socket.socket:
        if self.name == "localhost":
            try:
                return socket.create_connection(("127.0.0.1", self.engine), timeout=WAIT)
            except OSError:
                return socket.create_connection(("::1", self.engine), timeout=WAIT)
        return socket.create_connection(("127.0.0.1", self.engine), timeout=WAIT)


def _head(sock: socket.socket) -> tuple[bytes, bytes]:
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = sock.recv(CHUNK)
        if not chunk:
            return b"", data
        data += chunk
        if len(data) > HEAD_MAX:
            return b"", b""
    head, _, rest = data.partition(b"\r\n\r\n")
    return head, rest


def _split(head: bytes) -> tuple[bytes, list[tuple[bytes, bytes]]]:
    lines = head.split(b"\r\n")
    fields = []
    for line in lines[1:]:
        name, _, value = line.partition(b":")
        if name.strip():
            fields.append((name.strip(), value.strip()))
    return lines[0], fields


def _join(first: bytes, fields: list[tuple[bytes, bytes]]) -> bytes:
    return b"\r\n".join([first] + [n + b": " + v for n, v in fields]) + b"\r\n\r\n"


def _pipe(src: socket.socket, dst: socket.socket, tap: bytearray | None = None) -> None:
    try:
        while True:
            chunk = src.recv(CHUNK)
            if not chunk:
                break
            if tap is not None and len(tap) < stage_page.BODY_LIMIT:
                tap.extend(chunk)
            dst.sendall(chunk)
    except OSError:
        pass
    try:
        dst.shutdown(socket.SHUT_WR)
    except OSError:
        pass


def _policy(value: bytes, allowed: bytes) -> bytes:
    out = []
    for policy in value.split(b","):
        kept = FRAME_ANCESTORS.sub(lambda m: m.group(1), policy)
        parts = [p.strip() for p in kept.split(b";") if p.strip()]
        out.append(b"; ".join(parts + [allowed]))
    return b", ".join(out)


def _send_page(upstream: socket.socket, client: socket.socket, page: stage_page.Page, rest: bytes) -> None:
    def put(data: bytes) -> None:
        if data:
            client.sendall(b"%x\r\n%s\r\n" % (len(data), data))

    whole = True
    try:
        put(page.feed(rest))
        while not page.ended:
            chunk = upstream.recv(CHUNK)
            if not chunk:
                break
            put(page.feed(chunk))
        put(page.feed(b"", final=True))
    except (ValueError, zlib.error):
        whole = False
    if whole:
        client.sendall(b"0\r\n\r\n")


class _Handler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        client: socket.socket = self.request
        client.settimeout(WAIT)
        engine_port: int = self.server.engine
        allowed: bytes = self.server.ancestors
        mine = ("127.0.0.1:%d" % self.server.server_address[1]).encode("ascii")
        theirs = ("%s:%d" % (self.server.name, engine_port)).encode("ascii")
        upstream = None
        try:
            head, rest = _head(client)
            if not head:
                return
            first, fields = _split(head)
            own = stage_page.own_reply(first, fields)
            if own:
                client.sendall(own)
                client.close()
                return
            upgrade = any(n.lower() == b"upgrade" for n, _ in fields)
            asked = stage_page.path_of(first)
            named = stage_page.command_named(first)
            ours = stage_page.framed_by_us(first, fields, self.server.ours, self.server.known)
            if ours:
                fields = stage_page.asks_plain(fields)
            out = []
            for name, value in fields:
                low = name.lower()
                if low in DROPPED_UP and not (upgrade and low == b"connection"):
                    continue
                if low == b"host":
                    value = theirs
                elif low in (b"origin", b"referer"):
                    value = value.replace(b"//" + mine, b"//" + theirs, 1)
                out.append((name, value))
            if not upgrade:
                out.append((b"Connection", b"close"))
            upstream = self.server.upstream()
        except OSError:
            try:
                client.close()
            except OSError:
                pass
            return
        try:
            upstream.sendall(_join(first, out) + rest)
            client.settimeout(None)
            upstream.settimeout(None)
            body = bytearray(rest) if named == "" else None
            threading.Thread(target=_pipe, args=(client, upstream, body), daemon=True).start()
            head, rest = _head(upstream)
            while ours and head and re.match(rb"HTTP/1\.\d 1(?!01)\d\d ", head):
                more = b"" if b"\r\n\r\n" in rest else upstream.recv(CHUNK)
                rest += more
                if b"\r\n\r\n" in rest:
                    head, _, rest = rest.partition(b"\r\n\r\n")
                elif not more:
                    return
            if not head:
                return
            first, fields = _split(head)
            if named is not None:
                command = named or stage_page.command_in(bytes(body or b""))
                if command:
                    _tell(self.server.product, command, stage_page.answered_ok(first, rest))
            kind = stage_page.value_of(fields, b"content-type").lower()
            html = b"text/html" in kind
            code = first.split(b" ")[1:2]
            switching = code == [b"101"]
            sniffed = not kind and stage_page.value_of(fields, b"x-content-type-options").lower() != b"nosniff"
            tagged = (ours and (html or sniffed) and code not in ([b"204"], [b"205"], [b"304"], [b"101"])
                      and not code[0].startswith(b"3") and stage_page.Page.readable(fields))
            nonce = ""
            if tagged:
                url = "http://" + mine.decode("ascii") + stage_page.SCRIPT_PATH.decode("ascii")
                where = [i for i, (n, _) in enumerate(fields) if n.lower() == b"content-security-policy"]
                policies = [(i, p) for i in where for p in fields[i][1].decode("latin-1").split(",")]
                admitted = stage_page.admit([p for _, p in policies], url)
                if admitted is None:
                    tagged = False
                else:
                    kept, nonce = admitted
                    for i in where:
                        joined = ", ".join(p for (j, _), p in zip(policies, kept) if j == i)
                        fields[i] = (fields[i][0], joined.encode("latin-1"))
                    page = stage_page.Page(fields, nonce, sniffed, self.server.bridge)
                    fields = [(n, v) for n, v in fields if n.lower() not in stage_page.STALE
                              and n.lower() not in (b"content-length", b"content-encoding", b"transfer-encoding")]
                    fields += [(b"Cache-Control", b"no-store"), (b"Transfer-Encoding", b"chunked")]
            framed = False
            out = []
            for name, value in fields:
                low = name.lower()
                if low in DROPPED_DOWN and not (switching and low == b"connection"):
                    continue
                if html and low in ISOLATION:
                    continue
                if low == b"content-security-policy":
                    value, framed = _policy(value, allowed), True
                elif low == b"content-security-policy-report-only":
                    value = FRAME_ANCESTORS.sub(lambda m: m.group(1), value)
                elif low == b"location":
                    value = stage_page.through(value, engine_port, mine)
                out.append((name, value))
            if html and not framed:
                out.append((b"Content-Security-Policy", allowed))
            if not switching:
                out.append((b"Connection", b"close"))
            if tagged:
                self.server.known.add(asked)
                client.sendall(_join(first.replace(b"HTTP/1.0", b"HTTP/1.1", 1), out))
                _send_page(upstream, client, page, rest)
            else:
                client.sendall(_join(first, out) + rest)
                _pipe(upstream, client)
        except OSError:
            return
        finally:
            for s in (upstream, client):
                try:
                    s.close()
                except OSError:
                    pass


_lock = threading.Lock()
_open: dict[int, tuple[_Server, int]] = {}
_listeners: list[Callable[[str, str, bool], None]] = []


def on_command(listener: Callable[[str, str, bool], None]) -> None:
    if listener not in _listeners:
        _listeners.append(listener)


def _tell(product: str, command: str, ok: bool) -> None:
    for listener in _listeners:
        listener(product, command, ok)


def ensure(engine: int, ports: range, name: str = "127.0.0.1", product: str = "", bridge: bool = False) -> int:
    with _lock:
        for port, (_, target) in _open.items():
            if target == engine:
                return port
        first = engine % len(ports) if ports else 0
        for port in [*ports[first:], *ports[:first]]:
            if port in _open:
                continue
            try:
                server = _Server(port, engine, name, product, bridge)
            except OSError:
                continue
            threading.Thread(target=server.serve_forever, name="stage-relay-%d" % port, daemon=True).start()
            _open[port] = (server, engine)
            return port
    return 0


def relays() -> set[int]:
    with _lock:
        return set(_open)


def close(engine: int) -> None:
    with _lock:
        for port in [p for p, (_, target) in _open.items() if target == engine]:
            server, _ = _open.pop(port)
            threading.Thread(target=_end, args=(server,), daemon=True).start()


def _end(server: _Server) -> None:
    server.shutdown()
    server.server_close()


def close_all() -> None:
    with _lock:
        held = list(_open.values())
        _open.clear()
    for server, _ in held:
        server.shutdown()
        server.server_close()
