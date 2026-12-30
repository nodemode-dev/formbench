import json
import os
import sys
import time

import httpx
import pytest

from conftest import start_engine, stop_engine
from test_mcp_agents import call, text_of, window_key

APP = "formtxt"
STILL = "#!/bin/sh\ntrap '' HUP\necho $$ > %s\nexec sleep 300\n"
pytestmark = pytest.mark.skipif(os.name == "nt", reason="the stand-in app is a shell script")


def alive(pid):
    try:
        with open(f"/proc/{pid}/stat", encoding="utf-8") as fh:
            return fh.read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError:
        pass
    if sys.platform.startswith("linux"):
        return False
    try:
        os.kill(pid, 0)
    except OSError:
        return False
    return True


def ends(pid, seconds=30):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline and alive(pid):
        time.sleep(0.2)
    return not alive(pid)


def left(engine):
    return [json.loads(p.read_text(encoding="utf-8")) for p in engine["data"].glob("stage-started*.json")]


@pytest.fixture
def family_root(tmp_path):
    folder = tmp_path / APP
    folder.mkdir()
    launcher = folder / APP
    launcher.write_text(STILL % (tmp_path / "pid"), encoding="utf-8")
    launcher.chmod(0o755)
    return tmp_path


def opened(engine, root):
    with httpx.Client(base_url=engine["base"], trust_env=False, timeout=60, headers={"x-formbench-client": "window", "origin": engine["base"], **window_key(engine)}) as window:
        window.get("/")
        body = window.post("/api/commands/stage.open", json={"product": APP}).json()
    assert body["ok"] and body["result"]["started"], body
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline and not (root / "pid").exists():
        time.sleep(0.1)
    pid = int((root / "pid").read_text(encoding="utf-8"))
    assert alive(pid)
    return pid


def test_an_app_on_the_stage_ends_with_its_own_engine_and_with_nobody_elses(family_root):
    name = "stage-left-data"
    first = start_engine(name, FB_FAMILY_ROOT=str(family_root))
    others = []
    try:
        pid = opened(first, family_root)
        assert [item["owner"]["pid"] for item in left(first)] == [first["proc"].pid]

        listed = call(first, "list_products", {})
        assert not listed.is_error, text_of(listed)
        time.sleep(1.5)
        assert alive(pid), "connecting an agent's MCP server ended the app on the Stage"

        others.append(start_engine(name, FB_FAMILY_ROOT=str(family_root)))
        time.sleep(1.5)
        assert alive(pid), "a second FormBench ended the app of the first"
        stop_engine(others[-1])
        assert alive(pid) and len(left(first)) == 1

        first["proc"].kill()
        first["proc"].wait(timeout=10)
        assert alive(pid) and len(left(first)) == 1
        assert not call(first, "list_products", {}).is_error
        time.sleep(1.5)
        assert alive(pid), "an agent's MCP server is not the one to clean up"

        others.append(start_engine(name, FB_FAMILY_ROOT=str(family_root)))
        assert ends(pid), "what a crash left is ended by the next start"
        assert left(first) == []
    finally:
        for engine in (first, *others):
            stop_engine(engine)
        if (family_root / "pid").exists() and alive(int((family_root / "pid").read_text(encoding="utf-8"))):
            os.kill(int((family_root / "pid").read_text(encoding="utf-8")), 9)


def test_a_list_from_an_older_version_and_a_number_used_again_are_read_right(monkeypatch, tmp_path):
    from app.core import config
    from app.stage import family

    ended = []
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(family, "_end_group", lambda pid, birth: ended.append((pid, birth)))
    mine = family._birth(os.getpid())
    files = {
        "stage-started.json": [{"product": "a", "pid": 11, "birth": "1"}],
        "stage-started-1.json": {"owner": {"pid": os.getpid(), "birth": mine}, "apps": [{"product": "b", "pid": 22, "birth": "2"}]},
        "stage-started-2.json": {"owner": {"pid": os.getpid(), "birth": mine + "0"}, "apps": [{"product": "c", "pid": 33, "birth": "3"}]},
        "stage-started-3.json": "not a list",
    }
    for name, body in files.items():
        (tmp_path / name).write_text(json.dumps(body), encoding="utf-8")
    family.reap()
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and len(ended) < 2:
        time.sleep(0.05)
    assert sorted(ended) == [(11, "1"), (33, "3")]
    assert [p.name for p in tmp_path.glob("stage-started*.json")] == ["stage-started-1.json"]
