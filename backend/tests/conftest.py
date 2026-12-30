import importlib
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent

APP_ID = "formbench"
APP_MODULE = "app.main:app"
ENV_PREFIX = "FR"
DATA_ENV = "FR_DATA_DIR"
PORT_ENV = "FR_PORT"
CLAIM_CODE = "test-claim-code-" + "c" * 24
ENGINE_PORT = 8280
FRONTEND_PORT = 5280
HEALTH_PATH = "/api/health"
VERSION_PATH = "/api/health"
VERSION_KEY = "version"
WINDOW_ORIGINS = [
    "http://localhost:5280",
    "http://127.0.0.1:5280",
    "http://localhost:5281",
    "http://127.0.0.1:5281",
    "tauri://localhost",
    "http://tauri.localhost",
]
WS_PATH = "/api/events"
VERSION_SITES = [
    ("backend/app/version.py", r'^VERSION = "([^"]+)"'),
    ("frontend/package.json", r'^  "version": "([^"]+)"'),
    ("src-tauri/Cargo.toml", r'^version = "([^"]+)"'),
    ("src-tauri/tauri.conf.json", r'^  "version": "([^"]+)"'),
]
STRIP_EXEMPT = []
INDEX_HTML = "<!doctype html><title>FormBench</title><!--fr:meta--><p>test window</p>"

_SANDBOX = Path(tempfile.mkdtemp(prefix=f"{APP_ID}-tests-"))
for _name in ("data", "home", "static"):
    (_SANDBOX / _name).mkdir()
(_SANDBOX / "static" / "index.html").write_text(INDEX_HTML, encoding="utf-8")
shutil.copytree(REPO / "data", _SANDBOX / "repo-data")


def engine_env(data, port, **extra):
    env = {k: v for k, v in os.environ.items() if not k.startswith(f"{ENV_PREFIX}_")}
    env.update({
        DATA_ENV: str(data),
        PORT_ENV: str(port),
        "FR_ENV": "desktop",
        "FR_BASE_PATH": "/",
        "FR_REPO_DATA_DIR": str(_SANDBOX / "repo-data"),
        "FR_STATIC_DIR": str(_SANDBOX / "static"),
        "FR_CLAIM_CODE": CLAIM_CODE,
        "HOME": str(_SANDBOX / "home"),
        "USERPROFILE": str(_SANDBOX / "home"),
    })
    env.update(extra)
    return env


for _key in [k for k in os.environ if k.startswith(f"{ENV_PREFIX}_")]:
    os.environ.pop(_key)
os.environ.update(engine_env(_SANDBOX / "data", ENGINE_PORT))
sys.path.insert(0, str(BACKEND))


def pytest_sessionfinish(session, exitstatus):
    shutil.rmtree(_SANDBOX, ignore_errors=True)


def own_origin():
    return f"http://127.0.0.1:{ENGINE_PORT}"


@pytest.fixture(scope="session")
def app():
    module, _, attr = APP_MODULE.partition(":")
    return getattr(importlib.import_module(module), attr)


@pytest.fixture(scope="session")
def client(app):
    from fastapi.testclient import TestClient

    with TestClient(app, base_url=own_origin()) as c:
        yield c


@pytest.fixture
def reviewing(client):
    from app.auth import local
    from app.core import db

    with db.session() as s:
        local.owner(s).role = local.REVIEWER_ROLE
    yield
    with db.session() as s:
        local.owner(s).role = local.ROLE


@pytest.fixture(scope="session")
def repo_versions():
    found = {}
    for rel, pattern in VERSION_SITES:
        text = (REPO / rel).read_text(encoding="utf-8")
        match = re.search(pattern, text, re.MULTILINE)
        found[rel] = match.group(1) if match else None
    return found


@pytest.fixture(scope="session")
def repo_version(repo_versions):
    return next(iter(repo_versions.values()))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def get_json(url, timeout=2.0):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.status, json.loads(r.read().decode("utf-8") or "null")


def start_engine(name, **extra):
    port = free_port()
    data = _SANDBOX / name
    data.mkdir(exist_ok=True)
    env = engine_env(data, port, **extra)
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", APP_MODULE, "--host", "127.0.0.1", "--port", str(port)],
        cwd=BACKEND, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 90
    ready = False
    while time.monotonic() < deadline and proc.poll() is None:
        try:
            status, _ = get_json(base + HEALTH_PATH)
            ready = status == 200
        except OSError:
            ready = False
        if ready:
            break
        time.sleep(0.25)
    if not ready:
        proc.kill()
        out = proc.communicate(timeout=5)[0].decode("utf-8", "replace")
        raise RuntimeError(f"engine did not answer {HEALTH_PATH} within 90 s:\n{out[-4000:]}")
    return {"base": base, "port": port, "data": data, "env": env, "proc": proc}


def stop_engine(info):
    info["proc"].terminate()
    try:
        info["proc"].wait(timeout=10)
    except subprocess.TimeoutExpired:
        info["proc"].kill()


@pytest.fixture(scope="session")
def engine():
    info = start_engine("engine-data")
    yield info
    stop_engine(info)


@pytest.fixture(scope="session")
def production_engine():
    info = start_engine("production-data", FR_ENV="production", FR_SECRET_KEY="test-secret-key-for-the-suite")
    yield info
    stop_engine(info)
