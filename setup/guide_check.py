#!/usr/bin/env python3
import argparse
import atexit
import http.server
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SLOTS = 3
CHROMES = ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome")
MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
LOOPBACK = re.compile(r"^http://(127\.0\.0\.1|localhost):(\d{2,5})(/.*)?$")
DOES = ("open", "act", "look")
KEYS = {"target", "cmd", "css", "role", "text", "menu"}
SANDBOX = "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
PAGE = f"""<!doctype html><html lang="en"><meta charset="utf-8"><title>Guide check</title>
<style>html,body{{margin:0;height:100%;overflow:hidden;background:#14161b}}iframe{{position:fixed;inset:0;width:100%;height:100%;border:0}}</style>
<iframe title="App" sandbox="{SANDBOX}" allow="clipboard-read; clipboard-write; fullscreen; autoplay" referrerpolicy="origin"></iframe>"""


def fail(text: str) -> None:
    print(text, file=sys.stderr)
    raise SystemExit(2)


def problems(guide) -> list[str]:
    if not isinstance(guide, dict) or not isinstance(guide.get("steps"), list):
        return ["a guide is {checked, version, steps: [...]}"]
    steps, out = guide["steps"], []
    if not 1 <= len(steps) <= 6:
        out.append("1 to 6 steps a row, this has %d" % len(steps))
    for i, step in enumerate(steps, 1):
        if not isinstance(step, dict):
            out.append("step %d is not an object" % i)
            continue
        extra = set(step) - {"do", "find", "say", "done"}
        if extra:
            out.append("step %d has unknown keys: %s" % (i, ", ".join(sorted(extra))))
        if step.get("do") not in DOES:
            out.append("step %d: do is open, act or look" % i)
        say = step.get("say")
        if not isinstance(say, str) or not say.strip() or len(say) > 160:
            out.append("step %d: say is 1 to 160 characters" % i)
        elif "\u2014" in say or "\u2013" in say:
            out.append("step %d: say holds a long dash" % i)
        out += ["step %d: %s" % (i, p) for p in find_problems(step.get("find"))]
        done = step.get("done")
        if done is None:
            continue
        if step.get("do") != "act":
            out.append("step %d: only an act step has done" % i)
        elif not isinstance(done, dict) or len(done) != 1 or next(iter(done)) not in ("command", "used", "appears", "manual"):
            out.append("step %d: done is one of command, used, appears, manual" % i)
        elif "appears" in done:
            out += ["step %d: done.appears: %s" % (i, p) for p in find_problems(done["appears"])]
    if steps and isinstance(steps[-1], dict) and steps[-1].get("do") != "look":
        out.append("the last step is a look")
    return out


def find_problems(find) -> list[str]:
    if not isinstance(find, dict):
        return ["find is missing"]
    kinds = KEYS & set(find)
    if len(kinds) != 1:
        return ["find has exactly one of target, cmd, css, role, text, menu"]
    extra = set(find) - kinds - {"in"} - ({"name"} if "role" in kinds else set())
    out = ["find has unknown keys: %s" % ", ".join(sorted(extra))] if extra else []
    kind = kinds.pop()
    if kind == "menu":
        if not isinstance(find["menu"], list) or not find["menu"] or not all(isinstance(m, str) and m for m in find["menu"]):
            out.append("menu is a list of names")
    elif not isinstance(find[kind], str) or not find[kind]:
        out.append("%s is text" % kind)
    return out


def load(path: Path, wanted: list[str]) -> list[dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        fail("%s could not be read: %s" % (path, exc))
    if isinstance(data, dict) and isinstance(data.get("changes"), list):
        rows = []
        for c in data["changes"]:
            probe = c.get("to") if c.get("op") == "probe" else (c.get("to") or {}).get("probe") if c.get("op") == "row-add" else None
            row = c.get("row") or (c.get("to") or {}).get("id") if probe else ""
            if row and probe.get("guide"):
                rows.append({"id": row, "title": row, "guide": probe["guide"]})
    elif isinstance(data, dict) and isinstance(data.get("rows"), list):
        rows = [{"id": r["id"], "title": r.get("feature") or r["id"], "guide": (r.get("probe") or {}).get("guide")} for r in data["rows"]]
        rows = [r for r in rows if r["guide"]]
    elif isinstance(data, dict):
        rows = [{"id": k, "title": k, "guide": v} for k, v in data.items()]
    else:
        fail("%s is neither a comparison (with rows) nor {row: guide}" % path)
    if wanted:
        rows = [r for r in rows if r["id"] in wanted or r["id"].rsplit(".", 1)[-1] in wanted]
    return rows


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def slot() -> object:
    import fcntl

    folder = Path(tempfile.gettempdir())
    said = False
    while True:
        for i in range(SLOTS):
            handle = open(folder / ("formbench-guide-check-%d.lock" % i), "a+")
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return handle
            except OSError:
                handle.close()
        if not said:
            print("%d checks are running already; waiting for one to end." % SLOTS, file=sys.stderr)
            said = True
        time.sleep(1.0)


def chrome() -> str:
    found = os.environ.get("CHROME") or next((shutil.which(c) for c in CHROMES if shutil.which(c)), None)
    if not found and os.path.exists(MAC_CHROME):
        found = MAC_CHROME
    return found or fail("Google Chrome was not found. Set CHROME to its path.")


def playwright() -> str:
    npm = shutil.which("npm")
    root = subprocess.run([npm, "root", "-g"], capture_output=True, text=True, check=False).stdout.strip() if npm else ""
    if not root or not (Path(root) / "playwright" / "package.json").is_file():
        fail("Playwright for Node was not found in npm's global folder. Install it with: npm install -g playwright")
    return str(Path(root) / "playwright" / "package.json")


def checkout(folder: Path, product: str, home: Path, port: int, env: dict) -> tuple[list[str], str]:
    from app.stage import family

    backend, dist = folder / "backend", folder / "frontend" / "dist"
    python = next((p for p in (backend / "venv" / "bin" / "python", backend / "venv" / "Scripts" / "python.exe") if p.is_file()), None)
    if python is None:
        fail("%s has no backend/venv. Install the engine first, or start the app yourself and give its address." % folder)
    if not (dist / "index.html").is_file():
        fail("%s has no built window. Run npm ci and npm run build in frontend first." % folder)
    for prefix in dict.fromkeys((product.upper(), family.recipe(product)["prefix"])):
        env.update({prefix + "_PORT": str(port), prefix + "_ENGINE_PORT": str(port), prefix + "_HOST": "127.0.0.1", prefix + "_DATA_DIR": str(home / "data")})
        env.update({prefix + name: str(dist) for name in ("_DIST", "_STATIC", "_WINDOW_DIST", "_FRONTEND_DIST")})
        env[prefix + "_WINDOW_CLAIM_PRINT"] = "1"
    return [str(python), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)], str(backend)


def packaged(place: Path, product: str, home: Path, port: int, env: dict) -> tuple[list[str], str]:
    from app.stage import family, portal

    app = {**family.app(product), "enginePort": port}
    exe = place if place.is_file() else portal.executable({"product": product, "path": str(place)})
    if exe is None:
        fail("%s is neither a checkout (backend/app/main.py) nor an installed package of %s." % (place, product))
    os.environ["HOME"], before = str(home), os.environ.get("HOME", "")
    program, image = family._opened(exe, app)
    launch = family.engine_launch(program, app)
    os.environ["HOME"] = before
    if image is not None:
        atexit.register(image.end)
    if launch is None:
        fail(family.headless_why(app, program) or "%s holds no engine that can start alone." % place)
    argv, cwd, extra = launch
    env.update(extra)
    return argv, cwd


def begin(folder: Path, product: str, home: Path, wait: int) -> tuple[subprocess.Popen, str]:
    from app.stage import family

    port = free_port()
    env = {k: v for k, v in os.environ.items() if not k.startswith(("FB_", "FR_")) and k not in ("VIRTUAL_ENV", "PYTHONHOME", "PYTHONPATH")}
    env.update({"HOME": str(home), "XDG_DATA_HOME": str(home / "share"), "XDG_CONFIG_HOME": str(home / "config"), "BROWSER": "none", "NO_COLOR": "1", "PYTHONUNBUFFERED": "1"})
    (home / "data").mkdir()
    argv, cwd = (checkout if (folder / "backend" / "app" / "main.py").is_file() else packaged)(folder, product, home, port, env)
    path, key_line, key_path = family._window_secret({"id": product}, env)

    def printed(until: float) -> str:
        while True:
            text = (home / "engine.log").read_text(encoding="utf-8", errors="replace")
            claim = family.CLAIM.search(text)
            if claim:
                return "/" + claim.group(0).split("/", 3)[-1].lstrip("/") if "/" in claim.group(0)[8:] else "/#" + claim.group(0).split("#", 1)[1]
            key = re.search(re.escape(key_line) + r"\s*([A-Za-z0-9_.-]{16,256})", text) if key_line else None
            if key:
                return key_path.replace("{key}", key.group(1))
            if time.time() >= until:
                print("The engine printed no claim or key; its window is opened without one.", file=sys.stderr)
                return "/"
            time.sleep(0.25)

    log = open(home / "engine.log", "wb")
    proc = subprocess.Popen(argv, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
    end = time.time() + wait
    while time.time() < end and proc.poll() is None:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return proc, "http://127.0.0.1:%d%s" % (port, path or printed(time.time() + 10))
        except OSError:
            time.sleep(0.5)
    halt(proc)
    fail("The engine did not answer within %d s. Its last lines:\n%s" % (wait, (home / "engine.log").read_text(errors="replace")[-1500:]))


def halt(proc: subprocess.Popen) -> None:
    for sign in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sign)
            proc.wait(8)
        except ProcessLookupError:
            return
        except subprocess.TimeoutExpired:
            continue


class _Parent(http.server.BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        body = PAGE.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args) -> None:
        return


def show(line: dict, quiet: bool) -> None:
    print("%-8s %s" % (line["verdict"], line["row"]))
    for s in line["steps"]:
        if quiet and s["state"] == "resolved":
            continue
        tail = s["reason"] if s["state"] != "resolved" else s["found"] + (" -> opened " + s["opened"] if s.get("opened") else "")
        if s.get("own"):
            tail += " [the app's own bridge: %s]" % s["own"]
        if s.get("ms", 0) > 3000 and s["state"] == "resolved":
            tail += " [slow: %.1f s]" % (s["ms"] / 1000)
        if "done" in s:
            tail += " [done: %s]" % (s["done"] or "not seen")
        print("           %d %-4s %-8s %s" % (s["n"], s["do"], s["state"], tail))


def main() -> int:
    ap = argparse.ArgumentParser(description="Check that guided benchmark steps resolve in a running Form app.",
                                 epilog="Example: setup/guide_check.py http://127.0.0.1:8210/ guides.json --rows r001,r002 --shots /tmp/shots")
    ap.add_argument("address", help="the running app's address, with its claim or key if it needs one, or the folder of an installed and built checkout, or an installed package (its folder or its AppImage), which is then started and stopped")
    ap.add_argument("--app", default="", help="the app's id, for example formlit, when neither the rows nor the folder's name say it")
    ap.add_argument("--start-wait", type=int, default=180, help="seconds a checkout's engine may take to answer (180)")
    ap.add_argument("file", type=Path, help="a comparison or a proposal whose rows have probe.guide, or a JSON object of {row: guide}")
    ap.add_argument("--wait", type=int, default=6000, help="milliseconds to look for each control before saying it is not there (6000)")
    ap.add_argument("--rows", default="", help="only these rows, separated by commas (formtxt.r001 or r001)")
    ap.add_argument("--act", action="store_true", help="also do act steps that end with used or appears, by a real click on the ringed control; use a throwaway copy of the app")
    ap.add_argument("--shots", type=Path, help="write one picture a step to this folder")
    ap.add_argument("--before", default="", help='steps run after each load, as JSON, for example [{"do":"open","find":{"text":"Skip"},"say":"-"}]')
    ap.add_argument("--ready", default="", help="wait for this selector after each load")
    ap.add_argument("--settle", type=int, default=1200, help="milliseconds to wait after each load (1200)")
    ap.add_argument("--keep", action="store_true", help="load the app once and run all rows in it, faster but rows can disturb each other")
    ap.add_argument("--size", default="1180x820", help="the size of the app's window (1180x820, about what the Stage gives it)")
    ap.add_argument("--light", action="store_true", help="ask the app for its light look")
    ap.add_argument("--json", type=Path, help="also write the results to this file")
    ap.add_argument("--failures", action="store_true", help="print only the steps that did not resolve")
    args = ap.parse_args()

    folder = Path(args.address).expanduser()
    match = LOOPBACK.match(args.address)
    if not match and not folder.exists():
        fail("The address is http://127.0.0.1:PORT/... or http://localhost:PORT/..., the folder of a checkout, or an installed package (its folder or its AppImage).")
    wanted = [r.strip() for r in args.rows.split(",") if r.strip()]
    rows = load(args.file, wanted)
    if not rows:
        fail("No row with a guide was found in %s%s." % (args.file, " for " + args.rows if args.rows else ""))
    bad = {r["id"]: problems(r["guide"]) for r in rows}
    bad = {k: v for k, v in bad.items() if v}
    for row, why in bad.items():
        print("%-8s %s\n           %s" % ("format", row, "\n           ".join(why)))
    rows = [r for r in rows if r["id"] not in bad]
    if not rows:
        return 1
    try:
        before = json.loads(args.before) if args.before else []
        width, height = (int(n) for n in args.size.lower().split("x"))
    except ValueError as exc:
        fail("--before is JSON and --size is WIDTHxHEIGHT: %s" % exc)

    tools = {"playwright": playwright(), "chrome": chrome()}
    held = slot()
    parent = free_port()
    os.environ["FB_PORT"] = str(parent)
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(REPO / "backend"))
    os.environ.setdefault("FB_DATA_DIR", str(Path(tempfile.gettempdir()) / "formbench-guide-check"))
    from app.stage import apps, family, frame_proxy

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    named = rows[0]["id"].split(".")[0]
    product = args.app or (named if named in apps.FAMILY else folder.resolve().name.lower().replace(".", ""))
    if not match:
        home = Path(tempfile.mkdtemp(prefix="formbench-app-"))
        atexit.register(shutil.rmtree, home, True)
        engine, address = begin(folder.resolve(), product, home, args.start_wait)
        atexit.register(halt, engine)
        match = LOOPBACK.match(address)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", parent), _Parent)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    ran: list[str] = []
    frame_proxy.on_command(lambda _product, command, ok: ran.append(command + ("" if ok else " (failed)")))
    relay = frame_proxy.ensure(int(match.group(2)), range(47400, 47500), match.group(1), product, family.recipe(product)["own_bridge"])
    if not relay:
        fail("No free port for the relay in 47400 to 47499.")
    base = "http://127.0.0.1:%d" % relay
    if args.shots:
        args.shots.mkdir(parents=True, exist_ok=True)
    job = {**tools, "parent": "http://127.0.0.1:%d/" % parent, "address": base + (match.group(3) or "/"), "base": base + "/",
           "rows": rows, "act": args.act, "shots": str(args.shots.resolve()) if args.shots else "", "before": before, "ready": args.ready,
           "settle": args.settle, "wait": args.wait, "keep": args.keep, "width": width, "height": height, "scheme": "light" if args.light else "dark"}
    results, code, own, errors = [], 0, "", []
    with tempfile.TemporaryDirectory(prefix="formbench-guide-") as tmp:
        path = Path(tmp) / "job.json"
        path.write_text(json.dumps(job), encoding="utf-8")
        proc = subprocess.Popen(["node", str(Path(__file__).with_name("guide_check.mjs")), str(path)], stdout=subprocess.PIPE, text=True)
        try:
            for raw in proc.stdout:
                try:
                    line = json.loads(raw)
                except ValueError:
                    print(raw, end="", file=sys.stderr)
                    continue
                if "hello" in line and not own:
                    bridge = line["hello"].get("own")
                    own = "%s, %s" % (line["hello"].get("title") or "untitled window", "own bridge, version %s" % bridge.get("version") if bridge else "no bridge of its own")
                    print("app      " + own)
                elif "fatal" in line:
                    print("failed   " + line["fatal"])
                    code, errors = 1, line["errors"]
                elif "again" in line:
                    print(line["again"], file=sys.stderr)
                elif "row" in line:
                    results.append(line)
                    show(line, args.failures)
                elif "end" in line:
                    errors = line["errors"]
            proc.wait()
        except KeyboardInterrupt:
            proc.terminate()
            code = 130
    frame_proxy.close_all()
    server.shutdown()
    held.close()
    count = {v: sum(1 for r in results if r["verdict"] == v) for v in ("run", "partly", "failed")}
    print("%d rows: %d run, %d partly (a later step waits for the person), %d failed%s"
          % (len(results) + len(bad), count["run"], count["partly"], count["failed"], ", %d with a wrong format" % len(bad) if bad else ""))
    if ran:
        print("engine commands seen: " + ", ".join(sorted(set(ran))[:20]))
    if code == 1 and errors:
        print("the window said: " + " | ".join(errors[:5]))
    if args.json:
        args.json.write_text(json.dumps({"app": own, "address": base, "results": results, "format": bad, "commands": ran, "errors": errors}, indent=1), encoding="utf-8")
    return code or (1 if bad or count["failed"] or proc.returncode else 0)


if __name__ == "__main__":
    raise SystemExit(main())
