import os
import subprocess
import sys
import threading
import time

import httpx
import pytest

from conftest import BACKEND, own_origin, start_engine, stop_engine
from test_mcp_agents import call, http, keep_answering, text_of, window_key

QUEUE = "Choose who reviews"


def cli(engine, *words, **more):
    return subprocess.run([sys.executable, "-m", "app.cli", *words], cwd=BACKEND, env={**engine["env"], **more}, capture_output=True, text=True,
                          stdin=subprocess.DEVNULL, timeout=150)


@pytest.fixture(scope="module")
def engine():
    info = start_engine("confirm-data")
    yield info
    stop_engine(info)


@pytest.fixture
def agent(client):
    from app.core import agent_keys

    return {agent_keys.AGENT_HEADER: agent_keys.AGENT_KEY, "origin": own_origin()}


@pytest.fixture
def shut_window(monkeypatch):
    from app.routers import agents

    monkeypatch.setattr(agents, "_seen", {"at": None})


def test_the_command_line_sends_and_reviews_only_after_a_yes_in_the_window(engine):
    http(engine["base"], "/api/agent/consent", headers=window_key(engine))
    for choice, words in (("deny", "declined"), ("once", QUEUE)):
        stop = threading.Event()
        keep_answering(engine, choice, stop)
        try:
            done = cli(engine, "reviews.queue")
        finally:
            stop.set()
        assert done.returncode == 1 and words in done.stderr, done.stderr
        assert "Answer in the FormBench window" in done.stderr


def test_the_window_is_shown_what_it_is_about_and_an_answer_covers_one_call(engine):
    http(engine["base"], "/api/agent/consent", headers=window_key(engine))
    key = (engine["data"] / "agent" / "agent.key").read_text(encoding="utf-8")
    sid = "0" * 8 + "-0000-0000-0000-" + "0" * 12
    result, asked = {}, []
    ask = {"command": "reviews.decide", "args": {"submission": sid, "decision": "rejected", "reason": "No\u202e evidence"}}
    caller = threading.Thread(target=lambda: result.update(r=http(engine["base"], "/api/agent/confirm", "POST", ask, {"x-formbench-agent-key": key})))
    caller.start()
    deadline = time.monotonic() + 10
    while not asked and time.monotonic() < deadline:
        asked = http(engine["base"], "/api/agent/consent", headers=window_key(engine))[1]["requests"]
        time.sleep(0.05)
    assert asked[0]["owner"] is True and asked[0]["offers"] == ["deny", "once"] and asked[0]["yes"] == "Sign it"
    assert f"Benchmark: {sid}" in asked[0]["notes"] and "Reason: No\\u202e evidence" in asked[0]["notes"]
    answer = f"/api/agent/consent/{asked[0]['id']}"
    assert http(engine["base"], answer, "POST", {"answer": "always"}, window_key(engine))[0] == 400
    assert http(engine["base"], answer, "POST", {"answer": "once"}, {"x-formbench-agent-key": key})[0] == 403
    assert http(engine["base"], answer, "POST", {"answer": "once"}, window_key(engine))[0] == 200
    caller.join(30)
    assert result["r"][1]["allowed"] is True


def test_with_nobody_to_ask_the_command_line_does_nothing(engine, tmp_path):
    done = cli(engine, "reviews.queue", FB_DATA_DIR=str(tmp_path))
    assert done.returncode == 1 and "nobody could be asked" in done.stderr
    done = cli(engine, "submissions.send", "session=1", "name=Sam", "confirm=true", FB_DATA_DIR=str(tmp_path))
    assert done.returncode == 1 and "nobody could be asked" in done.stderr


@pytest.mark.skipif(os.name == "nt", reason="needs a pseudo-terminal")
@pytest.mark.parametrize(("typed", "words", "more"), [("load\n", QUEUE, {}), ("yes\n", "Stopped", {}), ("load\n", "nobody could be asked", {"FORMBENCH_TERMINAL": "1"})])
def test_without_a_window_a_person_types_the_word_on_a_real_terminal(engine, tmp_path, typed, words, more):
    from ptyprocess import PtyProcessUnicode

    env = {**engine["env"], "FB_DATA_DIR": str(tmp_path), **more}
    proc = PtyProcessUnicode.spawn([sys.executable, "-m", "app.cli", "reviews.queue"], cwd=str(BACKEND), env=env)
    text, sent = "", False
    while True:
        try:
            text += proc.read()
        except EOFError:
            break
        if "Type load" in text and not sent:
            sent = True
            proc.write(typed)
    assert words in text, text
    assert sent is (not more)


def test_a_page_session_without_the_window_key_cannot_send_or_review(engine):
    with httpx.Client(base_url=engine["base"], timeout=30) as c:
        c.get("/")
        client = {"x-formbench-client": "window"}
        for cid, args in (("submissions.send", {"session": 1, "name": "x", "confirm": True}), ("reviews.setup", {"login": "", "key": ""})):
            r = c.post(f"/api/commands/{cid}", json=args, headers=client)
            assert r.status_code == 403 and "was not opened from the link" in r.json()["error"]
        for cid, args in (("reviews.queue", {}), ("reviews.decide", {"submission": "x", "decision": "verified"})):
            r = c.post(f"/api/commands/{cid}", json=args, headers={**client, **window_key(engine)})
            assert r.status_code == 403 and "admin role" in r.json()["error"]


def test_an_agent_sees_the_apps_and_a_no_opens_nothing(engine):
    listed = call(engine, "list_stage_apps", {})
    assert not listed.is_error and "formlit" in text_of(listed) and "#claim=" not in text_of(listed)
    http(engine["base"], "/api/agent/consent", headers=window_key(engine))
    stop = threading.Event()
    keep_answering(engine, "deny", stop)
    try:
        for tool in ("open_stage_app", "stop_stage_app"):
            result = call(engine, tool, {"product": "formlit"})
            assert result.is_error and "declined" in text_of(result)
    finally:
        stop.set()


def test_an_allowed_open_runs_in_the_engine_and_shows_the_stage(client, agent, monkeypatch):
    from app.engine import cmd_stage
    from app.core import events
    from app.routers import agents

    state = {"product": "formlit", "name": "FormLit", "running": False, "can_start": True, "installed": None, "checkout": "/x", "opens_here": True, "why": ""}
    done, shown = [], []

    def status(pid, with_claim=False):
        assert with_claim is False
        return dict(state)

    def start(pid):
        done.append(("start", pid))
        state["running"] = True
        return {"started": True}

    monkeypatch.setattr(cmd_stage.family, "status", status)
    monkeypatch.setattr(cmd_stage.family, "start", start)
    monkeypatch.setattr(cmd_stage.family, "stop", lambda pid: done.append(("stop", pid)) or {"product": pid, "stopping": True})
    monkeypatch.setattr(events, "publish", lambda kind, **more: shown.append((kind, more.get("product"))))
    monkeypatch.setattr(agents, "_always", {"stage.open", "stage.stop"})
    body = client.post("/api/agent/run", headers=agent, json={"command": "stage.open", "args": {"product": "formlit"}}).json()
    assert body["allowed"] and body["status"] == 200 and body["result"]["started"] is True and ("stage.show", "formlit") in shown
    assert client.post("/api/agent/run", headers=agent, json={"command": "stage.stop", "args": {"product": "formlit"}}).json()["result"]["stopping"] is True
    assert done == [("start", "formlit"), ("stop", "formlit")]


@pytest.mark.parametrize("cid", ["submissions.send", "submissions.export", "reviews.queue", "reviews.decide", "tokens.create", "no.such"])
def test_an_agents_call_never_runs_what_is_the_owners(client, agent, monkeypatch, cid):
    from app.routers import agents

    monkeypatch.setattr(agents, "_always", {cid})
    body = client.post("/api/agent/run", headers=agent, json={"command": cid, "args": {}}).json()
    assert body["allowed"] is False and "does not run" in body["reason"]


def test_the_agent_routes_need_the_agent_key_and_an_open_window(client, agent, shut_window):
    from app.core import agent_keys

    for path in ("run", "confirm"):
        assert client.post(f"/api/agent/{path}", headers={"origin": own_origin()}, json={"command": "reviews.queue", "args": {}}).status_code == 403
        wrong = {"origin": own_origin(), agent_keys.WINDOW_HEADER: agent_keys.WINDOW_KEY}
        assert client.post(f"/api/agent/{path}", headers=wrong, json={"command": "reviews.queue", "args": {}}).status_code == 403
    body = client.post("/api/agent/confirm", headers=agent, json={"command": "reviews.queue", "args": {}}).json()
    assert body["allowed"] is False and body["window"] is False
    body = client.post("/api/agent/run", headers=agent, json={"command": "follows.set", "args": {"target": "product:formvis", "on": True}}).json()
    assert body["allowed"] is False and "not open" in body["reason"]
    assert client.post("/api/agent/confirm", headers=agent, json={"command": "settings.set", "args": {}}).json()["allowed"] is False
