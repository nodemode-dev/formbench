import gzip
import http.client
import re
import socket
import socketserver
import threading
import time

import pytest

from app.engine import stage_page
from app.stage import frame_proxy

DOC = b"<!doctype html>\n<!-- <head> --><html data-x='a>b'><head><meta charset=\"utf-8\"><title>App</title></head><body>hi</body></html>"
TAG = b'<script src="/__formbench/guide.js"></script>'
OURS = {"Sec-Fetch-Dest": "iframe", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "same-site", "Accept": "text/html"}
HTML = b"Content-Type: text/html; charset=utf-8\r\n"


def chunked(data, size):
    return b"".join(b"%x\r\n%s\r\n" % (len(data[i:i + size]), data[i:i + size]) for i in range(0, len(data), size)) + b"0\r\n\r\n"


class Engine(socketserver.BaseRequestHandler):
    def handle(self):
        data = b""
        while b"\r\n\r\n" not in data:
            data += self.request.recv(65536)
        head, _, body = data.partition(b"\r\n\r\n")
        want = int((re.search(rb"(?i)content-length: (\d+)", head) or [0, 0])[1])
        while len(body) < want:
            body += self.request.recv(65536)
        path = head.split(b" ")[1].split(b"?")[0].decode()
        self.server.heads.append(head)
        zipped = gzip.compress(DOC)
        replies = {
            "/": b"HTTP/1.1 200 OK\r\n" + HTML + b"ETag: \"v1\"\r\nX-Frame-Options: DENY\r\nContent-Length: %d\r\n\r\n" % len(DOC) + DOC,
            "/inner": b"HTTP/1.1 200 OK\r\n" + HTML + b"Content-Length: %d\r\n\r\n" % len(DOC) + DOC,
            "/chunked":b"HTTP/1.1 200 OK\r\n" + HTML + b"Transfer-Encoding: chunked\r\n\r\n" + chunked(DOC, 7),
            "/zipped": b"HTTP/1.1 200 OK\r\n" + HTML + b"Content-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n\r\n" + chunked(zipped, 31),
            "/brotli": b"HTTP/1.1 200 OK\r\n" + HTML + b"Content-Encoding: br\r\nContent-Length: 4\r\n\r\nabcd",
            "/untyped": b"HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n" % len(DOC) + DOC,
            "/strict": b"HTTP/1.1 200 OK\r\n" + HTML + b"Content-Security-Policy: script-src 'nonce-abc' 'strict-dynamic'; frame-ancestors 'none'\r\nContent-Length: %d\r\n\r\n" % len(DOC) + DOC,
            "/hashes": b"HTTP/1.1 200 OK\r\n" + HTML + b"Content-Security-Policy: script-src 'sha256-AAAA'\r\nContent-Length: %d\r\n\r\n" % len(DOC) + DOC,
            "/data": b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 15\r\n\r\n{\"page\":\"<head>",
            "/api/commands/run": b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 12\r\n\r\n{\"ok\":false}",
        }
        if path == "/slow":
            self.request.sendall(b"HTTP/1.1 200 OK\r\n" + HTML + b"\r\n" + DOC[:60])
            self.server.go.wait(5)
            self.request.sendall(DOC[60:])
            return
        self.request.sendall(replies.get(path, b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\n\r\n{\"ok\":true}\n"))


@pytest.fixture(scope="module")
def relay():
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), Engine)
    server.daemon_threads, server.heads, server.go = True, [], threading.Event()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    port = frame_proxy.ensure(server.server_address[1], range(47600, 47700), product="formtest")
    assert port
    yield server, port
    frame_proxy.close(server.server_address[1])
    server.shutdown()
    server.server_close()


def get(port, path, headers=None, method="GET", body=None):
    link = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    link.request(method, path, body, headers or {})
    reply = link.getresponse()
    data = reply.read()
    return reply, data


@pytest.mark.parametrize("path", ["/", "/chunked", "/zipped", "/untyped"])
def test_our_frame_gets_one_tag_and_nothing_else_changes(relay, path):
    _, port = relay
    reply, data = get(port, path, OURS)
    assert data.count(TAG) == 1 and data.replace(TAG, b"", 1) == DOC
    assert data.index(TAG) == data.index(b"<head>", data.index(b"-->")) + len(b"<head>")
    assert reply.getheader("etag") is None and reply.getheader("x-frame-options") is None


@pytest.mark.parametrize("headers", [
    {}, {**OURS, "Sec-Fetch-Dest": "document"}, {**OURS, "Sec-Fetch-Dest": "empty"},
    {"Accept": "text/html", "Referer": "http://127.0.0.1:9/"},
])
def test_no_other_reader_gets_the_tag(relay, headers):
    _, port = relay
    reply, data = get(port, "/untouched-page" if not headers else "/", headers)
    assert TAG not in data
    if headers:
        assert data == DOC and reply.getheader("etag") == '"v1"'


def test_an_inner_frame_is_left_alone_and_the_window_keeps_the_tag_when_it_reloads_itself(relay):
    _, port = relay
    inner = {**OURS, "Sec-Fetch-Site": "same-origin"}
    assert get(port, "/inner", inner)[1] == DOC
    assert TAG in get(port, "/", OURS)[1]
    assert TAG in get(port, "/", inner)[1]
    assert TAG in get(port, "/", {"Accept": "text/html", "Referer": "http://127.0.0.1:%d/" % port})[1]


def test_what_cannot_be_read_or_is_not_a_page_passes_through(relay):
    _, port = relay
    assert get(port, "/brotli", OURS)[1] == b"abcd"
    assert get(port, "/data", OURS)[1] == b'{"page":"<head>'


def test_conditions_are_dropped_only_for_our_frame(relay):
    server, port = relay
    get(port, "/", {**OURS, "If-None-Match": '"v1"', "Accept-Encoding": "br"})
    assert b"if-none-match" not in server.heads[-1].lower() and b"accept-encoding: identity" in server.heads[-1].lower()
    get(port, "/", {"If-None-Match": '"v1"', "Accept-Encoding": "br"})
    assert b"if-none-match" in server.heads[-1].lower() and b"accept-encoding: br" in server.heads[-1].lower()


def test_the_policy_admits_the_script_and_only_our_frame(relay):
    _, port = relay
    reply, data = get(port, "/strict", OURS)
    assert b'<script src="/__formbench/guide.js" nonce="abc"></script>' in data
    policy = reply.getheader("content-security-policy")
    assert "'none'" not in policy and "frame-ancestors 'self'" in policy and "*" not in policy
    reply, _ = get(port, "/hashes", OURS)
    assert "script-src 'sha256-AAAA' http://127.0.0.1:%d/__formbench/guide.js" % port in reply.getheader("content-security-policy")


def test_a_page_that_streams_still_streams(relay):
    server, port = relay
    server.go.clear()
    with socket.create_connection(("127.0.0.1", port), timeout=5) as link:
        link.sendall(b"GET /slow HTTP/1.1\r\nHost: x\r\n" + b"".join(b"%s: %s\r\n" % (k.encode(), v.encode()) for k, v in OURS.items()) + b"\r\n")
        got, end = b"", time.time() + 4
        while TAG not in got and time.time() < end:
            got += link.recv(65536)
        assert TAG in got and b"</html>" not in got
        server.go.set()
        while b"0\r\n\r\n" not in got:
            more = link.recv(65536)
            assert more
            got += more
    assert b"</html>" in got


def test_the_script_is_served_and_a_service_worker_cannot_hide_it(relay):
    _, port = relay
    reply, data = get(port, "/__formbench/guide.js")
    assert reply.status == 200 and data == stage_page.SCRIPT_FILE.read_bytes() and reply.getheader("x-content-type-options") == "nosniff"
    assert get(port, "/__formbench/other")[0].status == 404
    assert b"unregister" in get(port, "/sw.js", {"Service-Worker": "script"})[1]


def test_commands_are_reported_by_id_without_arguments(relay):
    _, port = relay
    told = []
    frame_proxy.on_command(lambda *what: told.append(what))
    get(port, "/api/commands/library.import", method="POST", body=b'{"path":"/home/secret"}')
    get(port, "/api/commands/run", method="POST", body=b'{"name":"edit.undo","params":{"id":"secret"}}')
    get(port, "/api/commands/catalogue", method="POST", body=b"{}")
    get(port, "/api/commands/library.import")
    assert told == [("formtest", "library.import", True), ("formtest", "edit.undo", False)]
