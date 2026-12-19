import re
import socket
import socketserver
import threading

from app.core import config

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

    def __init__(self, port: int, engine: int) -> None:
        self.engine = engine
        self.ancestors = ancestors().encode("ascii")
        super().__init__(("127.0.0.1", port), _Handler)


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


def _pipe(src: socket.socket, dst: socket.socket) -> None:
    try:
        while True:
            chunk = src.recv(CHUNK)
            if not chunk:
                break
            dst.sendall(chunk)
    except OSError:
        pass
    try:
        dst.shutdown(socket.SHUT_WR)
    except OSError:
        pass


def _policy(value: bytes, allowed: bytes) -> bytes:
    kept = FRAME_ANCESTORS.sub(lambda m: m.group(1), value)
    parts = [p.strip() for p in kept.split(b";") if p.strip()]
    return b"; ".join(parts + [allowed])


class _Handler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        client: socket.socket = self.request
        client.settimeout(WAIT)
        engine_port: int = self.server.engine
        allowed: bytes = self.server.ancestors
        mine = ("127.0.0.1:%d" % self.server.server_address[1]).encode("ascii")
        theirs = ("127.0.0.1:%d" % engine_port).encode("ascii")
        upstream = None
        try:
            head, rest = _head(client)
            if not head:
                return
            first, fields = _split(head)
            upgrade = any(n.lower() == b"upgrade" for n, _ in fields)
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
            upstream = socket.create_connection(("127.0.0.1", engine_port), timeout=WAIT)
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
            threading.Thread(target=_pipe, args=(client, upstream), daemon=True).start()
            head, rest = _head(upstream)
            if not head:
                return
            first, fields = _split(head)
            html = any(n.lower() == b"content-type" and b"text/html" in v.lower() for n, v in fields)
            switching = first.split(b" ")[1:2] == [b"101"]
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
                    value = value.replace(b"//" + theirs, b"//" + mine, 1).replace(b"//localhost:%d" % engine_port, b"//" + mine, 1)
                out.append((name, value))
            if html and not framed:
                out.append((b"Content-Security-Policy", allowed))
            if not switching:
                out.append((b"Connection", b"close"))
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


def ensure(engine: int, ports: range) -> int:
    with _lock:
        for port, (_, target) in _open.items():
            if target == engine:
                return port
        for port in ports:
            if port in _open:
                continue
            try:
                server = _Server(port, engine)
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
