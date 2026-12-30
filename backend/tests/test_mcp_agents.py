import asyncio
import json
import os
import stat
import sys
import threading
import time
import urllib.error
import urllib.request

import pytest
from mcp import Client
from mcp.client.stdio import StdioServerParameters

from conftest import BACKEND, CLAIM_CODE, start_engine, stop_engine

OWNER_ONLY = ("create_token", "revoke_token", "remove_passkey", "rename_passkey", "delete_comment", "set_role")
ADMIN_TOOLS = ("set_role", "set_setting", "import_legacy_parity", "import_parity", "export_parity", "update_product", "list_accounts")
HINTS = ("readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint")


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 120))


def stdio(engine):
    return StdioServerParameters(command=sys.executable, args=["-m", "app.mcp_stdio"], env=engine["env"], cwd=str(BACKEND))


def text_of(result):
    return "".join(getattr(part, "text", "") for part in result.content)


def call(engine, name, arguments):
    async def go():
        async with Client(stdio(engine)) as client:
            return await client.call_tool(name, arguments)

    return run(go())


def http(base, path, method="GET", body=None, headers=None):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(base + path, data=data, method=method, headers={"content-type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=30) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b"null")


def window_key(engine):
    if "window" not in engine:
        status, body = http(engine["base"], "/api/window/key", "POST", {"code": CLAIM_CODE})
        assert status == 200
        engine["window"] = {body["header"]: body["key"]}
    return engine["window"]


def keep_answering(engine, choice, stop):
    def loop():
        while not stop.is_set():
            status, body = http(engine["base"], "/api/agent/consent", headers=window_key(engine))
            for request in body.get("requests", []) if status == 200 else []:
                http(engine["base"], f"/api/agent/consent/{request['id']}", "POST", {"answer": choice}, window_key(engine))
            time.sleep(0.1)

    thread = threading.Thread(target=loop, daemon=True)
    thread.start()
    return thread


def test_the_engine_writes_private_agent_files(engine):
    folder = engine["data"] / "agent"
    found = json.loads((folder / "engine.json").read_text(encoding="utf-8"))
    assert found["port"] == engine["port"]
    assert len((folder / "agent.key").read_text(encoding="utf-8")) >= 32
    if os.name != "nt":
        assert stat.S_IMODE((folder / "agent.key").stat().st_mode) == 0o600


def test_outside_agents_see_no_admin_or_owner_only_tool(engine):
    async def go():
        async with Client(stdio(engine)) as client:
            return (await client.list_tools()).tools

    tools = run(go())
    names = {t.name for t in tools}
    assert "submit_report" in names and "list_products" in names
    for name in ADMIN_TOOLS + OWNER_ONLY:
        assert name not in names, name
    for tool in tools:
        hints = tool.annotations.model_dump(by_alias=True, exclude_none=True)
        assert tool.title and hints.get("title"), tool.name
        assert all(isinstance(hints.get(h), bool) for h in HINTS), tool.name
        assert not (hints["readOnlyHint"] and hints["destructiveHint"]), tool.name


@pytest.mark.parametrize("cid", ["tokens.create", "roles.set", "comments.delete", "settings.set", "parity.import_legacy"])
def test_run_command_refuses_token_minting_role_changes_deletes_and_admin_commands(engine, cid):
    result = call(engine, "run_command", {"id": cid, "params": {}})
    assert result.is_error
    assert any(word in text_of(result) for word in ("lacks the", "does not let", "needs the")), text_of(result)
    assert "Create a token" not in text_of(result) and "do not retry" in text_of(result), text_of(result)


def test_token_minting_is_refused_with_its_own_sentence(engine):
    result = call(engine, "run_command", {"id": "tokens.create", "params": {"name": "x", "scopes": ["read"]}})
    assert result.is_error and "do not let" not in text_of(result) and "mint or revoke access tokens" in text_of(result)


def test_a_write_with_no_window_open_is_refused(engine):
    result = call(engine, "follow", {"target": "product:formvis", "on": True})
    assert result.is_error and "not open" in text_of(result)


def test_a_write_waits_for_the_window_and_runs_once_allowed(engine):
    stop = threading.Event()
    keep_answering(engine, "once", stop)
    try:
        time.sleep(0.3)
        result = call(engine, "follow", {"target": "product:formvis", "on": True})
    finally:
        stop.set()
    assert not result.is_error, text_of(result)
    assert result.structured_content is not None


def test_a_declined_write_does_not_run(engine):
    stop = threading.Event()
    keep_answering(engine, "deny", stop)
    try:
        time.sleep(0.3)
        result = call(engine, "submit_report", {"kind": "feedback", "title": "agent probe", "body": "x", "site": "formbench"})
    finally:
        stop.set()
    assert result.is_error and "declined" in text_of(result)


def test_an_unauthenticated_claim_gets_no_window_key(engine):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    for body, headers in ((None, {}), ({}, {}), ({"code": "guess-" + CLAIM_CODE}, {}), ({"code": 7}, {}), ({"code": CLAIM_CODE + "x" * 300}, {}),
                          ({}, {"x-formbench-agent-key": key})):
        status, answer = http(engine["base"], "/api/window/key", "POST", body, headers)
        assert status == 403 and "key" not in (answer or {}), body


def test_the_launcher_code_claims_the_key_once_and_nothing_else_answers(engine):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    info = start_engine("claim-once-data")
    try:
        first = http(info["base"], "/api/window/key", "POST", {"code": CLAIM_CODE})
        assert first[0] == 200 and first[1]["key"]
        assert http(info["base"], "/api/window/key", "POST", {"code": CLAIM_CODE})[0] == 403
    finally:
        stop_engine(info)
    assert http(engine["base"], "/api/agent/consent", headers={"x-formbench-agent-key": key})[0] == 403
    assert http(engine["base"], "/api/agent/consent/x", "POST", {"answer": "once"}, {"x-formbench-agent-key": key})[0] == 403
    assert http(engine["base"], "/api/agent/ask", "POST", {"command": "follows.set", "args": {}})[0] == 403


def test_the_desktop_shell_gets_the_key_on_stdout_and_the_claim_route_is_gone():
    info = start_engine("stdout-data", FR_WINDOW_KEY_STDOUT="1")
    try:
        status, _ = http(info["base"], "/api/window/key", "POST", {"code": CLAIM_CODE})
        assert status == 404
        stop_engine(info)
        out = info["proc"].stdout.read().decode("utf-8", "replace")
        lines = [line for line in out.splitlines() if line.startswith("formbench-window-key: ")]
        assert len(lines) == 1 and len(lines[0].split(": ", 1)[1]) >= 32
        assert CLAIM_CODE not in out and "#claim=" not in out
    finally:
        stop_engine(info)


class Stream:
    def __init__(self, terminal):
        self.terminal, self.text = terminal, ""

    def isatty(self):
        return self.terminal

    def write(self, text):
        self.text += text

    def flush(self):
        return None


@pytest.mark.parametrize("terminal", [True, False])
def test_the_claim_link_is_printed_only_to_a_terminal(monkeypatch, terminal):
    from app.core import agent_keys

    monkeypatch.setattr(agent_keys, "CLAIM", {"digest": b"", "code": "printed-code-" + "p" * 20, "given": False})
    monkeypatch.delenv(agent_keys.STDOUT_ENV, raising=False)
    out = Stream(terminal)
    agent_keys.announce(out)
    assert ("printed-code-" in out.text) is terminal
    assert (out.text.strip() == agent_keys.TERMINAL_ONLY) is not terminal
    assert agent_keys.WINDOW_KEY not in out.text
    again = Stream(True)
    agent_keys.announce(again)
    assert again.text == ""


def test_the_claim_code_is_kept_as_a_digest_and_leaves_the_environment():
    from app.core import agent_keys

    assert len(agent_keys.CLAIM["digest"]) == 32 and agent_keys.CLAIM["given"] is True
    assert agent_keys.CLAIM_ENV not in os.environ
    assert agent_keys.claim_ok(CLAIM_CODE) and not agent_keys.claim_ok(CLAIM_CODE.upper())


def test_a_foreign_host_cannot_claim(client):
    r = client.post("/api/window/key", json={"code": CLAIM_CODE}, headers={"host": "evil.example"})
    assert r.status_code == 403 and "key" not in r.json()


def test_the_question_shows_every_argument_in_full():
    from app.routers import agents

    notes = agents.describe_args({"target": "row:formvis.r001", "points": list(range(200))})
    assert notes == ["points: " + json.dumps(list(range(200))), 'target: "row:formvis.r001"']


def test_arguments_too_long_to_show_are_refused_not_cut():
    from app.routers import agents

    assert isinstance(agents.describe_args({"body": "x" * 5000}), str)
    assert isinstance(agents.describe_args({f"a{n}": "x" * 1500 for n in range(8)}), str)
    assert "too long to show in full" in agents.describe_args({"body": "x" * 5000})


def test_a_long_note_summary_or_log_is_asked_about_by_its_beginning_and_says_how_much_follows():
    from app.routers import agents

    log = "a line of the log\n" * 11_000
    notes = agents.describe_args({"session": 3, "summary": "s" * 2000, "transcript": log})
    assert isinstance(notes, list) and notes[0] == "session: 3"
    assert notes[1].startswith('summary: "sss') and notes[1].endswith('" and 1,500 more characters, kept with the session on this computer')
    assert notes[2].startswith('transcript: "a line of the log\\n') and f'" and {len(log) - 500:,} more characters' in notes[2] and len(notes[2]) < 1200
    assert agents.describe_args({"note": "n" * 1500}) == ['note: "' + "n" * 1500 + '"']
    hidden = agents.describe_args({"note": "\u202e" * 4000})[0]
    assert "3,750 more characters" in hidden and "\u202e" not in hidden and len(hidden) <= agents.VALUE_LIMIT
    assert isinstance(agents.describe_args({"note": ["n" * 3000]}), str)


def test_an_agent_finishes_with_a_full_log_after_one_yes(engine):
    stop = threading.Event()
    keep_answering(engine, "once", stop)
    try:
        time.sleep(0.3)
        begun = json.loads(text_of(call(engine, "start_test_session", {"product": "formlit", "grades": ["none"]})))
        sid, row = begun["session"]["id"], begun["rows"][0]["id"]
        noted = call(engine, "record_result", {"session": sid, "row": row, "observed": "missing", "note": "n" * 4000})
        assert not noted.is_error and json.loads(text_of(noted))["result"]["note"] == "n" * 4000, text_of(noted)[:300]
        done = call(engine, "finish_test_session", {"session": sid, "transcript": "x" * 200_000, "summary": "s" * 2000})
    finally:
        stop.set()
    assert not done.is_error, text_of(done)[:300]
    assert json.loads(text_of(done))["session"]["has_transcript"] is True


def test_hidden_characters_are_shown_escaped():
    from app.routers import agents

    assert "\\u0301" in agents.describe_args({"title": "e\u0301\u0301"})[0]
    assert "\\u00a0" in agents.describe_args({"title": "a\u00a0\u2800b"})[0] and "\\u2800" in agents.describe_args({"title": "\u2800"})[0]
    line = agents.describe_args({"title": "safe\u202eexe.png\x1b[2J\nnext"})[0]
    assert "\u202e" not in line and "\x1b" not in line and "\n" not in line
    assert "\\u202e" in line and "\\u001b" in line and "\\n" in line


@pytest.mark.parametrize(("args", "expected"), [
    ({"target": "app:formvis", "on": True, "also": 1}, "unknown parameter also"),
    ({"target": "app:formvis", "On": True}, "not a plain lower-case identifier"),
    ({"a" * 41: 1}, "not a plain lower-case identifier"),
    ({"target": "app:formvis", "on": "yes"}, "on must be boolean"),
])
def test_arguments_are_checked_against_the_command_before_anyone_is_asked(engine, args, expected):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    status, body = http(engine["base"], "/api/agent/ask", "POST", {"command": "follows.set", "args": args}, {"x-formbench-agent-key": key})
    assert status == 200 and body["allowed"] is False and expected in body["reason"]
    assert http(engine["base"], "/api/agent/consent", headers=window_key(engine))[1]["requests"] == []


def test_always_is_never_offered_for_a_call_through_run_command(engine):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    http(engine["base"], "/api/agent/consent", headers=window_key(engine))
    result = {}
    ask = {"command": "follows.set", "args": {"target": "app:formvis", "on": True}, "free_text": True}
    caller = threading.Thread(target=lambda: result.update(r=http(engine["base"], "/api/agent/ask", "POST", ask, {"x-formbench-agent-key": key})))
    caller.start()
    asked, deadline = [], time.monotonic() + 10
    while not asked and time.monotonic() < deadline:
        asked = http(engine["base"], "/api/agent/consent", headers=window_key(engine))[1]["requests"]
        time.sleep(0.05)
    assert asked and asked[0]["offers"] == ["deny", "once"]
    assert asked[0]["notes"] == ['on: true', 'target: "app:formvis"']
    rid = asked[0]["id"]
    assert http(engine["base"], f"/api/agent/consent/{rid}", "POST", {"answer": "always"}, window_key(engine))[0] == 400
    assert http(engine["base"], f"/api/agent/consent/{rid}", "POST", {"answer": "deny"}, window_key(engine))[0] == 200
    caller.join(30)
    assert result["r"][1]["allowed"] is False


def test_the_role_cap_takes_admin_rights_away():
    from app.auth import local
    from app.engine.commands import CommandError, Identity, dispatch

    capped = Identity(account_id=local.owner_id(), via="mcp", client="stdio", role_cap="tester")
    with pytest.raises(CommandError) as err:
        dispatch("accounts.list", {}, capped)
    assert err.value.status == 403


def test_the_hint_helper_refuses_bad_definitions():
    from app import mcp_server

    with pytest.raises(TypeError):
        mcp_server.ann("Probe", readOnlyHint=True, destructiveHint=True, idempotentHint=True, openWorldHint=False)
    with pytest.raises(TypeError):
        mcp_server.ann("Probe", readOnlyHint=1, destructiveHint=False, idempotentHint=True, openWorldHint=False)
    with pytest.raises(TypeError):
        mcp_server.ann(" ", readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)


@pytest.mark.parametrize("command", ["tokens.create", "roles.set", "no.such.command"])
def test_the_engine_itself_never_asks_about_owner_only_or_unknown_commands(engine, command):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    status, body = http(engine["base"], "/api/agent/ask", "POST", {"command": command, "args": {}, "label": "read a report"},
                        {"x-formbench-agent-key": key})
    assert status == 200 and body["allowed"] is False and "does not ask" in body["reason"] and command not in body["reason"]


def test_no_window_counts_as_open_before_one_has_polled_even_just_after_boot(monkeypatch):
    from app.routers import agents

    assert agents._seen["at"] is None or agents._seen["at"] > 0
    monkeypatch.setattr(agents, "_seen", {"at": None})
    monkeypatch.setattr(agents.time, "monotonic", lambda: 30.0)
    assert agents.window_live() is False
    assert asyncio.run(agents.permit("follows.set", "Follow (follows.set)", {"target": "app:formvis", "on": True})) == agents.NO_WINDOW
    agents._seen["at"] = 25.0
    assert agents.window_live() is True
