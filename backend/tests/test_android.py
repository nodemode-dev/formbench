import json
import os
import shutil
import subprocess
import sys

import pytest
from conftest import BACKEND, REPO

pytest.importorskip("wsproto")

RUN = r'''
import json, sys, urllib.error, urllib.request
sys.path.insert(0, sys.argv[1])
import formbench_android

class Phone:
    opened = []
    def version(self, package):
        return {"ai.nodemode.formlit": "0.64.2", "ai.nodemode.dam": "1.36.3"}.get(package, "")
    def open(self, package):
        self.opened.append(package)
        return True
    def link(self, address):
        self.opened.append(address)
        return True

address, key = formbench_android.start(sys.argv[2], Phone()).split("\n")
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPCookieProcessor())

def ask(path, body=None, raw=None, held=key):
    headers = {"Origin": address, "x-formbench-client": "window", "content-type": "application/json"}
    if held:
        headers["x-formbench-window-key"] = held
    data = raw if raw is not None else None if body is None else json.dumps(body).encode()
    try:
        with opener.open(urllib.request.Request(address + path, data=data, headers=headers), timeout=30) as got:
            text = got.read().decode()
    except urllib.error.HTTPError as err:
        return err.code, err.read().decode()
    return 200, json.loads(text) if text[:1] in "{[" else text

page = ask("/")[1]
apps = {a["product"]: a for a in ask("/api/commands/stage.apps", {})[1]["result"]}
first = ask("/api/commands/stage.open", {"product": "formlit"})[1]["result"]
again = ask("/api/commands/stage.open", {"product": "formlit"})[1]["result"]
missing = ask("/api/commands/stage.open", {"product": "formpdf"})[1]["result"]
print("RESULT " + json.dumps({
    "address": address, "same": formbench_android.start(sys.argv[2], Phone()).split("\n")[0] == address, "page": "FormBench" in page,
    "formlit": apps["formlit"], "formdam": apps["formdam"], "formpdf": apps["formpdf"], "first": first, "again": again, "missing": missing,
    "stopped": ask("/api/commands/stage.stop", {"product": "formlit"})[1], "opened": Phone.opened,
    "saved": ask("/api/android/outbox?name=table.csv", raw=b"a,b"), "nokey": ask("/api/android/outbox?name=table.csv", raw=b"a,b", held="")[0],
    "outside": ask("/api/android/outbox?name=..%2Fkey", raw=b"a")[0], "dock": ask("/api/dock/agents")[0],
}))
'''


@pytest.fixture(scope="module")
def phone(tmp_path_factory):
    root = tmp_path_factory.mktemp("android")
    stage, home = root / "stage", root / "home"
    home.mkdir()
    stage.mkdir()
    shutil.copytree(BACKEND / "app", stage / "app", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copy(BACKEND / "formbench_android.py", stage)
    shutil.copytree(REPO / "data", stage / "formbench_data")
    (stage / "formbench_dist").mkdir()
    (stage / "formbench_dist" / "index.html").write_text("<!doctype html><html><head><title>FormBench</title></head><body></body></html>", encoding="utf-8")
    (stage / "THIRD-PARTY-NOTICES.txt").write_text("notices", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("FB_", "FR_"))}
    out = subprocess.run([sys.executable, "-c", RUN, str(stage), str(home)], capture_output=True, text=True, timeout=180, env=env, cwd=root)
    line = next((x for x in out.stdout.splitlines() if x.startswith("RESULT ")), "")
    assert line, out.stderr[-3000:]
    return json.loads(line[7:]), home


def test_the_engine_starts_once_inside_the_app_and_serves_the_window(phone):
    got, home = phone
    assert got["address"].startswith("http://127.0.0.1:") and got["same"] and got["page"]
    assert (home / "FormBench").is_dir()


def test_installed_apps_open_beside_formbench(phone):
    got, _ = phone
    assert got["formlit"]["installed"]["version"] == "0.64.2" and got["formlit"]["can_start"] and not got["formlit"]["opens_here"]
    assert got["formdam"]["installed"]["path"] == "ai.nodemode.dam"
    assert got["formpdf"]["installed"] is None and not got["formpdf"]["can_start"]
    assert got["first"]["started"] and got["first"]["running"] and got["again"]["started"]
    assert not got["missing"]["started"] and "not installed" in got["missing"]["next"]
    assert got["opened"] == ["ai.nodemode.formlit", "ai.nodemode.formlit"]
    assert got["stopped"]["ok"]


def test_a_saved_file_waits_in_exports_and_needs_the_window(phone):
    got, home = phone
    code, held = got["saved"]
    assert code == 200 and held["name"] == "table.csv" and held["path"].startswith(str(home / "FormBench" / "exports"))
    assert got["nokey"] == 404 and got["outside"] == 422
    assert got["dock"] == 403
