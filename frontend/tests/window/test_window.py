import hashlib
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pytest

WINDOW_DIR = Path(__file__).resolve().parent
REPO = WINDOW_DIR.parents[2]

APP_ID = "formbench"
ENGINE_DIR = REPO / "backend"
ENGINE_CMD = [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "{port}"]
ENGINE_ENV = {"FR_ENV": "desktop", "FR_BASE_PATH": "/", "FR_DATA_DIR": "{data}", "FR_PORT": "{port}", "FR_STATIC_DIR": "{dist}"}
CLEAR_ENV_PREFIX = "FR_"
DIST = REPO / "frontend" / "dist-desktop"
HEALTH_PATH = "/api/health"
PAGES = ["/"]
SETTLE_MS = 3000
CLS_LIMIT = 0.0
IGNORED_REQUESTS = []

CPU_SLOWDOWN = 4
NETWORK = {"offline": False, "latency": 150, "downloadThroughput": 1_600_000 / 8, "uploadThroughput": 750_000 / 8}

CLS_PROBE = """
window.__cls = 0;
window.__shifts = [];
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    if (e.hadRecentInput) continue;
    window.__cls += e.value;
    const who = (e.sources || []).map((s) => s.node ? `${s.node.nodeName}.${String(s.node.className || '').trim().split(/\\s+/)[0]}` : '?');
    window.__shifts.push(`${Math.round(e.startTime)}ms ${e.value.toExponential(2)} ${who.join(',')}`);
  }
}).observe({ type: 'layout-shift', buffered: true });
"""


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def engine():
    assert (DIST / "index.html").is_file(), f"build the window first: {DIST} has no index.html (npm run build)"
    port = free_port()
    sandbox = Path(tempfile.mkdtemp(prefix=f"{APP_ID}-window-"))
    (sandbox / "data").mkdir()
    (sandbox / "home").mkdir()
    values = {"port": str(port), "data": str(sandbox / "data"), "dist": str(DIST)}
    env = {k: v for k, v in os.environ.items() if not k.startswith(CLEAR_ENV_PREFIX)}
    env.update({k: v.format(**values) for k, v in ENGINE_ENV.items()})
    env["HOME"] = str(sandbox / "home")
    proc = subprocess.Popen([a.format(**values) for a in ENGINE_CMD], cwd=ENGINE_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline and proc.poll() is None:
        try:
            with urllib.request.urlopen(base + HEALTH_PATH, timeout=2) as r:
                if r.status == 200:
                    break
        except OSError:
            time.sleep(0.25)
    else:
        proc.kill()
        out = proc.communicate(timeout=5)[0].decode("utf-8", "replace")
        raise RuntimeError(f"engine did not answer {HEALTH_PATH}:\n{out[-4000:]}")
    yield base
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
    shutil.rmtree(sandbox, ignore_errors=True)


def ignored(url):
    return any(part in url for part in IGNORED_REQUESTS)


@pytest.mark.parametrize("path", PAGES)
def test_window_loads_throttled_without_shift_errors_or_refusals(engine, path):
    from playwright.sync_api import sync_playwright

    errors, failed = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.add_init_script(CLS_PROBE)
        cdp = page.context.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": CPU_SLOWDOWN})
        cdp.send("Network.enable")
        cdp.send("Network.emulateNetworkConditions", NETWORK)
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: failed.append(f"{r.url} {r.failure}") if not ignored(r.url) else None)
        page.on("response", lambda r: failed.append(f"{r.url} {r.status}") if r.status >= 400 and not ignored(r.url) else None)
        page.goto(engine + path, wait_until="load", timeout=120_000)
        page.wait_for_load_state("networkidle", timeout=120_000)
        page.wait_for_timeout(SETTLE_MS)
        cls = page.evaluate("window.__cls")
        shifts = page.evaluate("window.__shifts")
        title = page.title()
        browser.close()
    assert title, "the window has a title"
    assert not [f for f in failed if " 403" in f], f"requests refused by the guard: {failed}"
    assert not failed, f"failed requests: {failed}"
    assert not errors, f"console errors: {errors}"
    assert cls <= CLS_LIMIT, f"layout shift {cls}: {shifts}"


def boot(sandbox, port):
    values = {"port": str(port), "data": str(sandbox / "data"), "dist": str(DIST)}
    env = {k: v for k, v in os.environ.items() if not k.startswith(CLEAR_ENV_PREFIX)}
    env.update({k: v.format(**values) for k, v in ENGINE_ENV.items()})
    env.update({"HOME": str(sandbox / "home"), "FR_REPO_DATA_DIR": str(sandbox / "shipped")})
    proc = subprocess.Popen([a.format(**values) for a in ENGINE_CMD], cwd=ENGINE_DIR, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline and proc.poll() is None:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{HEALTH_PATH}", timeout=2) as r:
                if r.status == 200:
                    return proc, env
        except OSError:
            time.sleep(0.25)
    proc.kill()
    raise RuntimeError(proc.communicate(timeout=5)[0].decode("utf-8", "replace")[-4000:])


def halt(proc):
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


@pytest.fixture(scope="module")
def clashing_engine():
    import json

    assert (DIST / "index.html").is_file(), f"build the window first: {DIST} has no index.html (npm run build)"
    sandbox = Path(tempfile.mkdtemp(prefix=f"{APP_ID}-updates-"))
    (sandbox / "data").mkdir()
    (sandbox / "home").mkdir()
    shutil.copytree(REPO / "data", sandbox / "shipped")
    port = free_port()
    proc, env = boot(sandbox, port)
    halt(proc)
    edit = [sys.executable, "-m", "app.cli", "rows.update", "row=formvis.r001", "reason=checked by hand", "feature=My wording"]
    subprocess.run(edit, cwd=ENGINE_DIR, env=env, check=True, capture_output=True, timeout=120)
    releases = sandbox / "shipped" / "release"
    shipped = sorted(releases.glob("formai-parity-*.json"))[-1]
    doc = json.loads(shipped.read_text(encoding="utf-8"))
    doc["version"] = "9999.12.31"
    next(c for c in doc["comparisons"] if c["product"] == "formvis")["rows"][0]["feature"] = "Shipped wording"
    newer = releases / "formai-parity-9999.12.31.json"
    newer.write_bytes(json.dumps(doc, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8") + b"\n")
    (releases / (newer.name + ".sha256")).write_text(f"{hashlib.sha256(newer.read_bytes()).hexdigest()}  {newer.name}\n", encoding="utf-8")
    proc, _env = boot(sandbox, port)
    with sqlite3.connect(next((sandbox / "data").glob("*.db"))) as db:
        db.execute("update accounts set role = 'admin'")
    db.close()
    yield f"http://127.0.0.1:{port}"
    halt(proc)
    shutil.rmtree(sandbox, ignore_errors=True)


def test_data_updates_ask_about_a_field_changed_on_both_sides(clashing_engine):
    from playwright.sync_api import sync_playwright

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.add_init_script(CLS_PROBE)
        cdp = page.context.new_cdp_session(page)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": CPU_SLOWDOWN})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(clashing_engine + "/mod?tab=data-updates", wait_until="load", timeout=120_000)
        card = page.locator('[data-panel="data-updates"] .pv-prop[data-field="feature"]')
        card.wait_for(timeout=60_000)
        page.wait_for_timeout(SETTLE_MS)
        text = card.inner_text()
        cls = page.evaluate("window.__cls")
        shifts = page.evaluate("window.__shifts")
        card.get_by_role("button", name="Take shipped").click()
        card.wait_for(state="detached", timeout=30_000)
        empty = page.locator('[data-panel="data-updates"] .empty').is_visible()
        browser.close()
    assert "Yours: My wording" in text and "Shipped: Shipped wording" in text
    assert empty
    assert not errors, f"console errors: {errors}"
    assert cls <= CLS_LIMIT, f"layout shift {cls}: {shifts}"


def test_a_new_copy_shows_no_moderation_and_its_links_leave_the_window(engine):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1180, "height": 820})
        page.goto(engine + "/", wait_until="load", timeout=120_000)
        page.locator(".fb-side-nav a", has_text="Rankings").wait_for(timeout=60_000)
        page.wait_for_timeout(SETTLE_MS)
        shown = page.eval_on_selector_all(".fb-side-nav a", "all => all.filter((a) => a.offsetParent).map((a) => a.textContent.trim())")
        links = page.eval_on_selector_all("a.fb-soc", "all => all.map((a) => [a.protocol, a.target, a.rel, Boolean(a.getAttribute('aria-label'))])")
        browser.close()
    assert "Stage" in shown and "Moderation" not in shown and "Admin" not in shown
    assert len(links) == 10 and all(link == ["https:", "_blank", "noopener", True] for link in links)


def test_a_session_of_missing_checks_keeps_a_suggestion_typed_before_an_outcome(engine):
    from playwright.sync_api import sync_playwright

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(engine + "/test?product=formlit", wait_until="load", timeout=120_000)
        dialog = page.locator(".ts-start")
        dialog.wait_for(timeout=60_000)
        page.get_by_role("button", name="By grade").click()
        offered = page.locator(".ts-scope-count")
        page.wait_for_function("/^\\d+ checks?, /.test(document.querySelector('.ts-scope-count').textContent)", timeout=60_000)
        count = int(offered.inner_text().split(" ")[0])
        page.get_by_role("button", name="Start session").click()
        rows = page.locator(".ts-row")
        rows.first.wait_for(timeout=60_000)
        shown = rows.count()
        with page.expect_response(lambda r: "sessions.jot" in r.url, timeout=60_000) as saved:
            rows.first.get_by_role("button", name="Suggest").click()
            rows.first.locator(".fb-suggest textarea").fill("Put it in the File menu.")
        assert saved.value.ok
        page.reload(wait_until="load", timeout=120_000)
        rows.first.wait_for(timeout=60_000)
        kept = rows.first.locator(".fb-suggest textarea").input_value()
        marked = rows.first.locator('.ts-outcomes [aria-pressed="true"]').count()
        browser.close()
    assert 0 < count == shown
    assert kept == "Put it in the File menu." and marked == 0
    assert not errors


def test_what_was_typed_just_before_the_page_goes_is_kept(engine):
    from playwright.sync_api import sync_playwright

    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(engine + "/test?product=formvis", wait_until="load", timeout=120_000)
        page.locator(".ts-start").wait_for(timeout=60_000)
        page.wait_for_function("/^\\d+ checks?, /.test(document.querySelector('.ts-scope-count').textContent)", timeout=60_000)
        page.get_by_role("button", name="Start session").click()
        rows = page.locator(".ts-row")
        rows.first.wait_for(timeout=60_000)
        for at, words in ((0, "The first note."), (1, "The second note.")):
            rows.nth(at).get_by_role("button", name="Note").click()
            rows.nth(at).locator("textarea:visible").first.fill(words)
        page.reload(wait_until="load", timeout=120_000)
        rows.first.wait_for(timeout=60_000)
        session = [rows.nth(at).locator("textarea").first.input_value() for at in (0, 1)]

        page.goto(engine + "/stage?app=formcut", wait_until="load", timeout=120_000)
        idea = page.locator(".fb-stage-record textarea")
        idea.last.wait_for(timeout=60_000)
        with page.expect_response(lambda r: "sessions.jot" in r.url, timeout=60_000):
            idea.last.fill("Say where")
        idea.last.fill("Say where the file went.")
        page.reload(wait_until="load", timeout=120_000)
        idea.last.wait_for(timeout=60_000)
        page.wait_for_function("[...document.querySelectorAll('.fb-stage-record textarea')].at(-1).value !== ''", timeout=60_000)
        stage = idea.last.input_value()
        browser.close()
    assert session == ["The first note.", "The second note."]
    assert stage == "Say where the file went."
    assert not errors
