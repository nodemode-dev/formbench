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

from conftest import BACKEND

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
        status, body = http(engine["base"], "/api/window/key", "POST", {})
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


def test_only_the_window_key_answers_and_it_is_given_once(engine):
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    window_key(engine)
    assert http(engine["base"], "/api/window/key", "POST", {})[0] == 409
    assert http(engine["base"], "/api/agent/consent", headers={"x-formbench-agent-key": key})[0] == 403
    assert http(engine["base"], "/api/agent/consent/x", "POST", {"answer": "once"}, {"x-formbench-agent-key": key})[0] == 403
    assert http(engine["base"], "/api/agent/ask", "POST", {"command": "follows.set", "args": {}})[0] == 403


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
    assert status == 200 and body["allowed"] is False and "does not ask" in body["reason"]
