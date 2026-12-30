import hashlib
import json
import os
import stat
import subprocess
import sys
import time

import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import REPO, own_origin

STAND_IN = """#!/bin/sh
case "$1" in
  --version) echo "9.9.9 (stand-in)"; exit 0;;
  auth) echo '{"loggedIn": true}'; exit 0;;
  login) echo "Not logged in"; exit 0;;
esac
echo "stand-in started: $*"
echo "key:$FB_SECRET_KEY claim:$FB_CLAIM_CODE mark:$FORMBENCH_TERMINAL"
while read line; do echo "got $line"; done
"""
unix = pytest.mark.skipif(os.name == "nt", reason="the stand-in is a shell script")


@pytest.fixture
def window(client):
    from app.core import agent_keys

    return {agent_keys.WINDOW_HEADER: agent_keys.WINDOW_KEY, "origin": own_origin()}


@pytest.fixture
def stand_in(tmp_path, monkeypatch):
    from app.dock import programs, terminal

    for name in ("claude", "codex"):
        path = tmp_path / name
        path.write_text(STAND_IN)
        path.chmod(0o755)
        monkeypatch.setenv(f"FB_{name.upper()}_BIN", str(path))
    monkeypatch.setenv("SHELL", "/bin/sh")
    monkeypatch.setenv("FB_SECRET_KEY", "never-in-a-tab")
    programs.forget()
    yield tmp_path
    terminal.close_all()
    programs.forget()


def run_agents(*words):
    return subprocess.run([sys.executable, str(REPO / "setup" / "agents.py"), *words], capture_output=True, text=True, timeout=120)


def seen(session, text, limit=15):
    end = time.monotonic() + limit
    while time.monotonic() < end and text not in session.scrollback():
        time.sleep(0.05)
    return session.scrollback()


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "agents"), ("GET", "terminals"), ("POST", "terminals"), ("POST", "terminals/x/restart"), ("POST", "terminals/x/close"), ("POST", "terminals/x/ticket"),
    ("POST", "install"), ("GET", "chat"), ("POST", "chat/start"), ("POST", "chat/send"), ("POST", "chat/answer"), ("POST", "chat/ticket")])
def test_only_the_window_reaches_the_dock(client, method, path):
    from app.core import agent_keys

    client.get("/")
    for headers in ({}, {"x-formbench-client": "window"}, {agent_keys.AGENT_HEADER: agent_keys.AGENT_KEY}, {agent_keys.WINDOW_HEADER: "x" * 43}):
        r = client.request(method, f"/api/dock/{path}", headers={"origin": own_origin(), **headers}, **({"json": {"kind": "shell"}} if method == "POST" else {}))
        assert r.status_code == 403 and "Only the FormBench window" in r.json()["detail"]


def test_a_hosted_formbench_has_no_dock(client, window, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "LOCAL", False)
    assert client.get("/api/dock/terminals", headers=window).status_code == 403


def test_nothing_runs_until_it_is_asked_for_and_no_command_opens_a_terminal(client, window):
    from app.dock import terminal
    from app.engine.commands import REGISTRY

    assert terminal.SESSIONS == {}
    assert client.get("/api/dock/terminals", headers=window).json() == {"terminals": []}
    assert not [cid for cid in REGISTRY if "terminal" in cid or cid.startswith("dock")]


@unix
def test_a_tab_runs_the_program_without_formbench_secrets(client, window, stand_in):
    from app.dock import terminal

    status = client.get("/api/dock/agents", headers=window).json()
    assert status["claude"]["installed"] and status["claude"]["signedIn"] is True and status["codex"]["signedIn"] is False
    made = client.post("/api/dock/terminals", headers=window, json={"kind": "claude", "cols": 90, "rows": 9999, "prompt": "test\nFormLit"})
    assert made.status_code == 200, made.text
    tab = terminal.SESSIONS[made.json()["id"]]
    text = seen(tab, "mark:1")
    assert "--mcp-config formbench-mcp.json" in text.replace("\r\n", "") and "key: claim: mark:1" in text
    assert tab.rows == 500 and tab.cwd.endswith(os.path.join("agent-dock", "claude"))
    held = os.path.join(tab.cwd, "formbench-mcp.json")
    entry = json.loads(open(held, encoding="utf-8").read())["mcpServers"]["formbench"]
    assert stat.S_IMODE(os.stat(held).st_mode) == 0o600 and entry["args"][-1] == "mcp"
    assert not [k for k in entry["env"] if "KEY" in k or "TOKEN" in k or "SECRET" in k or "CLAIM" in k]
    assert "formbench-test" in open(os.path.join(tab.cwd, ".claude", "skills", "formbench-test", "SKILL.md"), encoding="utf-8").read()
    again = client.post("/api/dock/terminals", headers=window, json={"kind": "claude", "prompt": "one more"})
    assert again.json()["id"] == tab.id and "one more" in seen(tab, "got")
    assert client.post(f"/api/dock/terminals/{tab.id}/close", headers=window, json={}).status_code == 200
    assert client.post(f"/api/dock/terminals/{tab.id}/close", headers=window, json={}).status_code == 200
    assert tab.proc is not None and not tab.proc.isalive() and terminal.SESSIONS == {}


@unix
def test_the_stream_takes_one_ticket_for_one_terminal_once(client, window, stand_in):
    sid = client.post("/api/dock/terminals", headers=window, json={"kind": "codex"}).json()["id"]
    other = client.post("/api/dock/terminals", headers=window, json={"kind": "shell"}).json()["id"]
    ticket = client.post(f"/api/dock/terminals/{sid}/ticket", headers=window, json={}).json()["ticket"]
    here = {"origin": own_origin(), "host": own_origin().split("//")[1]}
    with client.websocket_connect(f"/api/dock/terminals/{sid}/socket?ticket={ticket}", headers=here) as ws:
        assert ws.receive_json() == {"type": "hello"}
        ws.send_text("not json")
        ws.send_json({"type": "resize", "cols": "wide", "rows": True})
        ws.send_json({"type": "input", "data": "hello\r"})
        text = ""
        while "got hello" not in text:
            text += ws.receive_json().get("data", "")
    spare = client.post(f"/api/dock/terminals/{sid}/ticket", headers=window, json={}).json()["ticket"]
    for target, value in ((sid, ticket), (sid, ""), (other, spare), (sid, spare)):
        with pytest.raises(WebSocketDisconnect):
            with client.websocket_connect(f"/api/dock/terminals/{target}/socket?ticket={value}", headers=here) as ws:
                ws.receive_json()
    fresh = client.post(f"/api/dock/terminals/{sid}/ticket", headers=window, json={}).json()["ticket"]
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/api/dock/terminals/{sid}/socket?ticket={fresh}", headers={**here, "origin": "https://evil.example"}) as ws:
            ws.receive_json()


@unix
def test_restart_keeps_the_tab_and_a_missing_program_says_how_to_get_it(client, window, stand_in, monkeypatch):
    from app.dock import agent_lookup, programs, terminal

    sid = client.post("/api/dock/terminals", headers=window, json={"kind": "codex"}).json()["id"]
    seen(terminal.SESSIONS[sid], "stand-in started")
    first = terminal.SESSIONS[sid].proc.pid
    assert client.post(f"/api/dock/terminals/{sid}/restart", headers=window, json={}).json()["id"] == sid
    assert "stand-in started" in seen(terminal.SESSIONS[sid], "stand-in started") and terminal.SESSIONS[sid].proc.pid != first
    assert client.post("/api/dock/terminals/none/restart", headers=window, json={}).status_code == 404
    monkeypatch.setattr(programs, "located", lambda kind, fresh=False: agent_lookup.Found(kind, "Grok", looked=["PATH"]))
    r = client.post("/api/dock/terminals", headers=window, json={"kind": "grok"})
    assert r.status_code == 409 and "was not found" in r.json()["detail"]
    assert client.post("/api/dock/terminals", headers=window, json={"kind": "rm"}).status_code == 422


def test_codex_gets_names_of_settings_never_their_values(client, monkeypatch):
    from app.dock import programs

    monkeypatch.setenv("FB_DATABASE_URL", "postgresql://me:hidden@db/x")
    line = " ".join(programs.argv("codex", "codex"))
    assert "'FB_DATABASE_URL'" in line and "hidden" not in line


def test_what_formbench_offers_agents_is_written_down():
    done = run_agents("--check")
    assert done.returncode == 0, done.stdout + done.stderr
    held = json.loads((REPO / "agents" / "manifest.json").read_text(encoding="utf-8"))
    offered = set(held["mcp"]["tools"])
    assert {"open_stage_app", "stop_stage_app", "list_stage_apps", "record_result"} <= offered
    assert not offered & {"send_submission", "export_submission", "review_queue", "decide_review"}
    assert held["dock"]["present"] is True and [s["name"] for s in held["skills"]] == ["formbench-test"]


def test_the_shared_dock_module_is_the_one_its_manifest_describes():
    folder = REPO / "frontend" / "src" / "dock"
    held = json.loads((folder / "MANIFEST.json").read_text(encoding="utf-8"))
    assert held["version"] == "2.4.2"
    assert {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.iterdir() if p.name != "MANIFEST.json"} == held["files"]


CHAT = """#!%s -u
import json, sys
words = sys.argv[1:]
if words[:1] == ["--version"]:
    print("9.9.9 (stand-in)")
    sys.exit()
if words[:1] == ["auth"]:
    print('{"loggedIn": true}')
    sys.exit()
say = lambda **event: print(json.dumps(event), flush=True)
say(type="system", subtype="init", session_id=words[words.index("--resume") + 1] if "--resume" in words else "s-1")
for line in sys.stdin:
    got = json.loads(line)
    if got["type"] == "user":
        text = got["message"]["content"][0]["text"]
        say(type="assistant", message={"id": "m", "content": [{"type": "text", "text": " ".join(words)}, {"type": "tool_use", "id": "t", "name": "Bash", "input": {"command": text}}]})
        say(type="control_request", request_id="ask", request={"subtype": "can_use_tool", "tool_name": "Bash", "input": {"command": text}})
    elif got["type"] == "control_response":
        say(type="user", message={"content": [{"type": "tool_result", "tool_use_id": "t", "content": got["response"]["response"]["behavior"]}]})
        say(type="result", subtype="success", session_id="s-1", result="")
"""


@pytest.fixture
def talker(tmp_path, monkeypatch):
    from app.dock import chat, programs, terminal

    path = tmp_path / "claude"
    path.write_text(CHAT % sys.executable)
    path.chmod(0o755)
    monkeypatch.setenv("FB_CLAUDE_BIN", str(path))
    monkeypatch.setenv("SHELL", "/bin/sh")
    programs.forget()
    yield path
    chat.stop(quiet=True)
    terminal.close_all()
    programs.forget()


def until(ws, kind, **like):
    seen_events = []
    while True:
        event = ws.receive_json()
        seen_events.append(event)
        if event["type"] == kind and all(event.get(k) == v for k, v in like.items()):
            return seen_events


@unix
def test_a_chat_asks_the_person_and_goes_on_in_a_tab(client, window, talker):
    from app.dock import terminal

    here = {"origin": own_origin(), "host": own_origin().split("//")[1]}

    def socket():
        ticket = client.post("/api/dock/chat/ticket", headers=window, json={}).json()["ticket"]
        return client.websocket_connect(f"/api/dock/chat/socket?ticket={ticket}", headers=here)

    before = client.get("/api/dock/chat", headers=window).json()
    assert before["installed"] and before["signedIn"] is True and before["running"] is False
    assert client.post("/api/dock/chat/send", headers=window, json={"text": "too early"}).status_code == 409
    with socket() as ws:
        until(ws, "state")
        assert client.post("/api/dock/chat/start", headers=window, json={"mode": "ask", "fresh": True}).json()["running"] is True
        assert client.post("/api/dock/chat/send", headers=window, json={"text": "ls"}).status_code == 200
        asked = until(ws, "permission")
        words = next(e["text"] for e in asked if e["type"] == "delta")
        assert "--strict-mcp-config" in words and "--allowedTools mcp__formbench" in words and "--permission-mode manual" in words
        assert asked[-1]["tool"] == "Bash" and asked[-1]["summary"] == "ls"
        assert client.post("/api/dock/chat/send", headers=window, json={"text": "again"}).status_code == 409
        assert client.post("/api/dock/chat/answer", headers=window, json={"id": "ask", "allow": False}).status_code == 200
        after = until(ws, "result")
        assert next(e for e in after if e["type"] == "tool_result")["text"] == "deny" and next(e for e in after if e["type"] == "permission_done")["allowed"] is False
    assert client.post("/api/dock/chat/answer", headers=window, json={"id": "ask", "allow": True}).status_code == 404
    with socket() as ws:
        replay = until(ws, "state")
        assert [e["type"] for e in replay][:1] == ["user"] and replay[-1]["session"] == "s-1" and not replay[-1]["state"] == "busy"
    held = client.post("/api/dock/terminals", headers=window, json={"kind": "claude", "resume": "s-1"}).json()
    assert held["title"] == "Claude Code (from Chat)" and "--resume s-1" in " ".join(terminal.SESSIONS[held["id"]].argv)
    for body in ({"kind": "claude", "resume": "--dangerously"}, {"kind": "codex", "resume": "s-1"}):
        assert client.post("/api/dock/terminals", headers=window, json=body).status_code == 422
    assert client.post("/api/dock/chat/stop", headers=window, json={}).json()["running"] is False


@unix
def test_installing_shows_the_makers_line_in_a_tab_and_looks_again(client, window, talker, monkeypatch):
    from app.dock import agent_lookup, programs, terminal

    monkeypatch.setattr(agent_lookup, "install_argv", lambda kind, env=None: ["/bin/sh", "-c", "echo getting it"])
    programs.report()
    made = client.post("/api/dock/install", headers=window, json={"kind": "codex"}).json()
    tab = terminal.SESSIONS[made["id"]]
    assert made["title"] == "Install Codex" and made["kind"] == "shell"
    assert "$ npm install -g @openai/codex" in tab.scrollback() and "getting it" in seen(tab, "getting it")
    end = time.monotonic() + 10
    while programs._kept["value"] is not None and time.monotonic() < end:
        time.sleep(0.1)
    assert programs._kept["value"] is None
    assert client.post("/api/dock/install", headers=window, json={"kind": "rm"}).status_code == 422
