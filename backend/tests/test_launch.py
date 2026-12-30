import asyncio
import json
import subprocess
import sys

import pytest
from mcp import Client
from mcp.client.stdio import StdioServerParameters

from conftest import _SANDBOX, BACKEND, REPO, engine_env, free_port

WAYS = (["run", "mcp"], ["mcp"], ["--mcp"])
MANIFEST = json.loads((REPO / "agents" / "manifest.json").read_text(encoding="utf-8"))


def desktop(name):
    return engine_env(_SANDBOX / name, free_port())


@pytest.mark.parametrize("words", WAYS, ids=" ".join)
def test_each_way_starts_the_same_mcp_server(words):
    async def go():
        params = StdioServerParameters(command=sys.executable, args=[str(BACKEND / "desktop_engine.py"), *words], env=desktop("launch-serve"), cwd=str(BACKEND))
        async with Client(params) as client:
            return [tool.name for tool in (await client.list_tools()).tools]

    assert asyncio.run(asyncio.wait_for(go(), 120)) == MANIFEST["mcp"]["tools"]


@pytest.mark.parametrize("words", WAYS, ids=" ".join)
def test_a_check_prints_one_line_and_leaves_nothing_behind(words, repo_version):
    env = desktop("launch-check")
    done = subprocess.run([sys.executable, str(BACKEND / "desktop_engine.py"), *words, "--check"], env=env, cwd=BACKEND, capture_output=True, text=True,
                          stdin=subprocess.DEVNULL, timeout=120)
    assert done.returncode == 0, done.stderr
    assert len(done.stdout.splitlines()) == 1
    assert json.loads(done.stdout) == {"app": "formbench", "version": repo_version, "tools": len(MANIFEST["mcp"]["tools"]), "transports": ["stdio"]}
    assert not (_SANDBOX / "launch-check").exists()


def test_other_words_do_not_start_it():
    import desktop_engine

    for words in ([], ["run"], ["run", "other"], ["other", "mcp"], ["--check"]):
        assert desktop_engine.mcp_options(words) is None


def test_the_manifest_names_the_launch_of_the_contract():
    assert MANIFEST["mcp"]["launch"] == {"binary": "formbench-engine", "args": ["run", "mcp"]}


def test_a_mac_gets_the_same_versions():
    def pins(name):
        return [line for line in (BACKEND / name).read_text(encoding="utf-8").splitlines() if line and not line.startswith("pywinpty")]

    assert pins("requirements_macos.txt") == pins("requirements.txt")
    assert all("==" in line for line in pins("requirements_macos.txt"))


def test_the_windows_launcher_hands_its_arguments_to_the_build():
    lines = (REPO / "formbench.bat").read_text(encoding="utf-8").splitlines()
    assert lines[lines.index(":desktopbuild") + 1] == "call build_app.bat %3 %4 %5 %6 %7 %8 %9"
