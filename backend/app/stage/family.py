import json
import os
import re
import secrets
import signal
import socket
import stat
import subprocess
import sys
import threading
import time
from collections import deque
from functools import lru_cache
from pathlib import Path
from urllib import request as urlreq
from urllib.error import HTTPError, URLError

from app.core import config
from app.engine import stage_image
from app.stage import apps as table_mod
from app.stage import frame_proxy, portal

ENGINES = Path(__file__).resolve().with_name("family_engines.json")
CLAIM = re.compile(r"https?://(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}/?(?:\?token=[A-Za-z0-9_-]{8,128})?#(?:claim|launch)=[A-Za-z0-9_-]{16,128}")
SECRET_URL = re.compile(r"[#?&](?:claim|launch|dam-key|key|token)=")
SECRET = re.compile(r"(#claim=|#launch=|window-key: |token=)[A-Za-z0-9_.-]{8,}")
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|[\x00-\x08\x0b-\x1f\x7f]")
BOOT = re.compile(r"^\s*(?:[\w-]+\|)*(boot|dev)(?:\|[\w-]+)*\)", re.MULTILINE)
ROOT_ENV = ("FB_FAMILY_ROOT", "FR_FAMILY_ROOT")
LOG_MAX = 400
PROBE_WAIT = 0.25
FRAME_WAIT = 2.0
STOP_WAIT = 5.0
IDENT_TTL = 10.0
IDENT_WAIT = 1.0
IDENT_BYTES = 65536
SAID_VERSION = re.compile(r"[vV]?\d+\.\d+\.\d+[0-9A-Za-z.+-]{0,24}")


class FamilyError(ValueError):
    pass


class Run:
    def __init__(self, app: dict, mode: str, argv: list[str], where: str) -> None:
        self.id = app["id"]
        self.app = app
        self.mode = mode
        self.argv = argv
        self.where = where
        self.started = time.time()
        self.lines: deque[str] = deque(maxlen=LOG_MAX)
        self.claims: list[str] = []
        self.secret = ""
        self.key_line = ""
        self.window_path = ""
        self.key = ""
        self.proc: subprocess.Popen | None = None
        self.exit: int | None = None
        self.stopping = False
        self.birth = ""
        self.image: stage_image.Image | None = None

    def alive(self) -> bool:
        return self.proc is not None and self.exit is None

    def claim(self) -> str:
        if self.secret and self.mode == "headless" and self.app["enginePort"]:
            return "http://127.0.0.1:%d%s" % (self.app["enginePort"], self.secret)
        if not self.claims:
            return ""
        order = (self.app["enginePort"],) if self.mode == "headless" else (self.app["windowPort"], self.app["enginePort"])
        for want in order:
            for url in self.claims:
                if want and _port_of(url) == want:
                    return url
        return self.claims[-1]

    def view(self) -> dict:
        return {"pid": self.proc.pid if self.proc else 0, "alive": self.alive(), "exit": self.exit, "stopping": self.stopping,
                "where": self.where, "mode": self.mode, "lines": [line for line in list(self.lines)[-8:]]}


_lock = threading.RLock()
_runs: dict[str, Run] = {}
_frames: dict[str, dict] = {}
_ident: dict[tuple[int, str, str], tuple[float, bool]] = {}
_said: dict[tuple[str, int], str] = {}
_shut: dict[str, str] = {}


def _own_ports() -> set[int]:
    return {config.PORT, config.FRONTEND_PORT, config.FRONTEND_PORT + 1}


def apps() -> list[dict]:
    return table_mod.table(_own_ports())


def app(pid: str) -> dict:
    found = next((a for a in apps() if a["id"] == pid), None)
    if found is None:
        raise FamilyError("FormBench does not know a Form app called %s." % pid)
    return found


def _port_of(url: str) -> int:
    match = re.match(r"https?://[^/?#]*:(\d+)", url)
    return int(match.group(1)) if match else 0


def _mine(path: Path) -> bool:
    if os.name == "nt":
        return path.is_file()
    try:
        info = path.stat()
    except OSError:
        return False
    return stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and os.access(path, os.X_OK)


def _launcher(folder: Path, pid: str) -> Path | None:
    path = folder / (pid + (".bat" if os.name == "nt" else ""))
    return path if _mine(path) else None


def _roots() -> list[Path]:
    roots = []
    for name in ROOT_ENV:
        raw = os.environ.get(name, "").strip()
        if raw:
            roots.append(Path(raw).expanduser())
            break
    if not getattr(sys, "frozen", False):
        roots.append(config.REPO_DIR.parent)
    return roots


def checkout(pid: str) -> Path | None:
    for root in _roots():
        try:
            names = [e.name for e in os.scandir(root) if e.is_dir() and e.name.lower() == pid]
        except OSError:
            continue
        for name in sorted(names):
            if _launcher(root / name, pid):
                return root / name
    return None


def _guess_installed(pid: str, name: str) -> Path | None:
    home = Path.home()
    if sys.platform == "darwin":
        for base in (Path("/Applications"), home / "Applications"):
            inner = base / ("%s.app" % name) / "Contents" / "MacOS"
            if inner.is_dir():
                exe = next((p for p in sorted(inner.iterdir()) if p.is_file() and os.access(p, os.X_OK)), None)
                if exe:
                    return exe
        return None
    if os.name == "nt":
        local = os.environ.get("LOCALAPPDATA") or str(home / "AppData" / "Local")
        bases = [Path(local), Path(local) / "Programs"]
        bases += [Path(os.environ[k]) for k in ("ProgramFiles", "ProgramFiles(x86)") if os.environ.get(k)]
        for base in bases:
            for exe in (base / name / ("%s.exe" % name), base / name / ("%s.exe" % pid)):
                if exe.is_file():
                    return exe
        return None
    for folder in (home / ".local" / "bin", home / "Applications"):
        try:
            for entry in sorted(os.scandir(folder), key=lambda e: e.name):
                low = entry.name.lower()
                if entry.is_file() and low.startswith(pid) and low.endswith(".appimage"):
                    return Path(entry.path)
        except OSError:
            continue
    for folder in (home / ".local" / "bin", Path("/usr/bin"), Path("/usr/local/bin"), Path("/opt") / name):
        exe = folder / pid
        if exe.is_file() and os.access(exe, os.X_OK):
            return exe
    return None


def installed(a: dict, records: list[dict]) -> tuple[dict | None, Path | None]:
    record = portal.install_of(table_mod.recorded_as(a["id"]), records)
    if record is not None:
        exe = portal.executable(record)
        if exe is not None:
            return record, exe
    exe = next((p for p in (_guess_installed(a["id"], n) for n in _packed_as(a)) if p is not None), None)
    if exe is not None:
        return record or {"product": a["id"], "channel": "", "version": "", "path": str(exe)}, exe
    return record, None


@lru_cache(maxsize=1)
def _recipes() -> dict:
    try:
        data = json.loads(ENGINES.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"default": {}, "apps": {}}
    return data if isinstance(data, dict) else {"default": {}, "apps": {}}


def recipe(pid: str) -> dict:
    data = _recipes()
    out = {"programs": ["{id}-engine"], "args": [], "port_env": "{prefix}_PORT", "env": {}, "cwd": "{home}", "prefix": "", "folder": "", "none": "",
           "claim_env": "", "key_env": "", "key_line": "", "window_path": "", "frame": "", "page_once": False, "own_bridge": False, "studio": True}
    out.update(data.get("default") or {})
    out.update((data.get("apps") or {}).get(pid) or {})
    out["prefix"] = out["prefix"] or re.sub(r"[^A-Z0-9]", "_", pid.upper())
    return out


def _packed_as(a: dict) -> list[str]:
    return list(dict.fromkeys(n for n in (recipe(a["id"])["folder"], a["name"], a["id"]) if n))


def frame_ports() -> range:
    raw = _recipes().get("frame_ports")
    if isinstance(raw, list) and len(raw) == 2 and all(isinstance(p, int) for p in raw) and 1024 < raw[0] <= raw[1] < 65536:
        return range(raw[0], raw[1] + 1)
    return range(0)


def _app_data(ident: str) -> str:
    home = Path.home()
    if sys.platform == "darwin":
        return str(home / "Library" / "Application Support" / ident)
    if os.name == "nt":
        return str(Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming") / ident)
    base = os.environ.get("XDG_DATA_HOME") or ""
    return str((Path(base) if base and Path(base).is_absolute() else home / ".local" / "share") / ident)


def _window_secret(a: dict, env: dict) -> tuple[str, str, str]:
    r = recipe(a["id"])
    path = r["window_path"]
    if r["claim_env"]:
        code = secrets.token_hex(32)
        env[r["claim_env"]] = code
        return (path or "/#claim={claim}").replace("{claim}", code), "", ""
    if r["key_env"]:
        key = secrets.token_hex(32)
        env[r["key_env"]] = key
        return path.replace("{key}", key), "", ""
    if r["key_line"] and path:
        return "", r["key_line"], path
    return "", "", ""


def _exe(name: str) -> str:
    return name + (".exe" if os.name == "nt" and not name.lower().endswith(".exe") else "")


def _resources(exe: Path, a: dict) -> Path:
    here = exe.parent
    for folder in [here / "../Resources"] + [here / "../lib" / n for n in _packed_as(a)]:
        if folder.is_dir():
            return folder.resolve()
    return here


def bundled_engine(exe: Path, a: dict) -> Path | None:
    r = recipe(a["id"])
    if r["none"]:
        return None
    here = exe.parent
    folders = [here, here / "../Resources/engine", here / "../Resources", here / "engine", here / "resources/engine", here / "resources"]
    folders += [here / "../lib" / n / sub for n in _packed_as(a) for sub in ("engine", "")]
    for name in (p.replace("{id}", a["id"]) for p in r["programs"]):
        program = _exe(name)
        for folder in folders:
            for candidate in (folder / name / program, folder / program):
                if candidate.is_file() and os.access(candidate, os.X_OK) and candidate.resolve() != exe.resolve():
                    return candidate.resolve()
    return None


def headless_why(a: dict, exe: Path) -> str:
    r = recipe(a["id"])
    if r["none"]:
        return r["none"]
    if stage_image.is_image(exe):
        return _shut.get(str(exe), "")
    if bundled_engine(exe, a) is None:
        names = ", ".join(p.replace("{id}", a["id"]) for p in r["programs"])
        return "%s's install at %s has no %s beside its program or in its resources, so it opens only as its own app. Reinstalling it with FormPortal, or a checkout in FB_FAMILY_ROOT, can open here." % (a["name"], exe.parent, names)
    return ""


def _opened(exe: Path, a: dict) -> tuple[Path, stage_image.Image | None]:
    if recipe(a["id"])["none"] or not stage_image.is_image(exe) or str(exe) in _shut:
        return exe, None
    image = stage_image.open_image(exe, a["id"])
    if image is None:
        _shut[str(exe)] = "%s is one packed file (%s) and this computer would not let FormBench open it, so it opens only as its own app." % (a["name"], exe.name)
        return exe, None
    inside = portal.program_in(image.folder / "usr" / "bin", a["id"])
    if inside is None or bundled_engine(inside, a) is None:
        image.end()
        _shut[str(exe)] = "%s's package %s holds no engine FormBench can start alone, so it opens only as its own app." % (a["name"], exe.name)
        return exe, None
    return inside, image


def engine_launch(exe: Path, a: dict) -> tuple[list[str], str, dict] | None:
    found = bundled_engine(exe, a)
    if found is None:
        return None
    r = recipe(a["id"])
    port = str(a["enginePort"] or 0)
    home, resources = str(Path.home()), str(_resources(exe, a))

    def fill(text: str) -> str:
        text = re.sub(r"\{beside:([\w.-]+)\}", lambda m: str(exe.parent / _exe(m.group(1))), text)
        text = re.sub(r"\{app_data:([\w.-]+)\}", lambda m: _app_data(m.group(1)), text)
        return (text.replace("{port}", port).replace("{home}", home).replace("{resources}", resources)
                .replace("{engine_dir}", str(found.parent)).replace("{id}", a["id"]).replace("{prefix}", r["prefix"]))

    env = {fill(k): fill(str(v)) for k, v in (r["env"] or {}).items()}
    port_env = fill(r["port_env"] or "")
    if port_env and a["enginePort"]:
        env[port_env] = port
    for prefix in {r["prefix"], re.sub(r"[^A-Z0-9]", "_", a["id"].upper())}:
        env.update({prefix + "_HOST": "127.0.0.1", prefix + "_WINDOW_CLAIM_PRINT": "1", prefix + "_NO_SHELL": "1"})
    cwd = fill(r["cwd"] or "{home}")
    if not Path(cwd).is_dir():
        Path(cwd).mkdir(parents=True, exist_ok=True)
    return [str(found)] + [fill(x) for x in r["args"]], cwd, env


def _answers(port: int, hosts: tuple[str, ...]) -> bool:
    if not port:
        return False
    for host in hosts:
        try:
            with socket.create_connection((host, port), timeout=PROBE_WAIT):
                return True
        except OSError:
            continue
    return False


def _names(a: dict) -> set[str]:
    found = {a["id"].lower(), a["name"].lower()}
    found |= {n.replace(".", "") for n in found}
    return {n for n in found if len(n) >= 4}


def _is_app(port: int, a: dict, host: str) -> bool:
    key = (port, host, a["id"])
    now = time.time()
    with _lock:
        hit = _ident.get(key)
        run = _runs.get(a["id"])
    if hit and now - hit[0] < IDENT_TTL:
        return hit[1]
    mine = run is not None and run.alive() and run.mode == "headless" and host == "127.0.0.1" and port == run.app["enginePort"]
    if mine and (a["id"], port) in _said:
        return True
    once = mine or recipe(a["id"])["page_once"]
    opener = urlreq.build_opener(urlreq.ProxyHandler({}))
    names, found = _names(a), False
    for path in ("/api/health",) if once else ("/api/health", "/"):
        req = urlreq.Request("http://%s:%d%s" % (host, port, path), headers={"Accept": "application/json, text/html"})
        try:
            with opener.open(req, timeout=IDENT_WAIT) as reply:
                body = reply.read(IDENT_BYTES)
        except HTTPError as err:
            body = err.read(IDENT_BYTES) if err.fp else b""
        except (URLError, OSError, ValueError):
            continue
        raw = body.decode("utf-8", errors="replace")
        text = raw.lower()
        found = any(n in text for n in names) or bool(once and re.match(r'\{\s*"ok"\s*:\s*true\b', text))
        if path == "/api/health" and (found or mine):
            with _lock:
                _said[(a["id"], port)] = _version_in(raw)
        if found:
            break
    if mine:
        return True
    with _lock:
        _ident[key] = (now, found)
    return found


def _version_in(text: str) -> str:
    try:
        said = json.loads(text)
    except ValueError:
        return ""
    value = said.get("version") if isinstance(said, dict) else None
    return value.lstrip("vV") if isinstance(value, str) and SAID_VERSION.fullmatch(value) else ""


def _checkout_version(repo: Path | None) -> str:
    if repo is None:
        return ""
    for name in ("src-tauri/tauri.conf.json", "frontend/package.json", "package.json"):
        try:
            found = _version_in((repo / name).read_text(encoding="utf-8"))
        except OSError:
            continue
        if found:
            return found
    return ""


def _version(live: dict) -> str:
    with _lock:
        return next((v for p in (live["enginePort"], live["windowPort"]) for v in [_said.get((live["id"], p), "")] if v), "")


def _live(a: dict) -> dict:
    with _lock:
        run = _runs.get(a["id"])
    return run.app if run is not None and run.alive() else a


def _probe(a: dict) -> tuple[bool, bool]:
    a = _live(a)
    engine = _answers(a["enginePort"], ("127.0.0.1",)) and _is_app(a["enginePort"], a, "127.0.0.1")
    window = _answers(a["windowPort"], ("127.0.0.1", "::1")) and _is_app(a["windowPort"], a, "localhost")
    return engine, window


def _has_window(a: dict) -> bool:
    return bool(a["enginePort"] or a["windowPort"] or a["shared"])


def strangers(a: dict) -> list[int]:
    a = _live(a)
    held = []
    for port, hosts, host in ((a["enginePort"], ("127.0.0.1",), "127.0.0.1"), (a["windowPort"], ("127.0.0.1", "::1"), "localhost")):
        if port and _answers(port, hosts) and not _is_app(port, a, host):
            held.append(port)
    return held


def _free_port(within: range = range(0)) -> int:
    taken = frame_proxy.relays()
    for port in [p for p in within if p not in taken and not _answers(p, ("127.0.0.1",))]:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
            except OSError:
                continue
            return s.getsockname()[1]
    return 0


def _ancestors(policies: list[str]) -> list[list[str]]:
    found = []
    for policy in policies:
        for part in policy.split(";"):
            words = part.strip().split()
            if words and words[0].lower() == "frame-ancestors":
                found.append([w.lower() for w in words[1:]])
    return found


def _ours() -> set[str]:
    own = set(config.window_origins())
    own |= {"http://127.0.0.1:%d" % config.PORT, "http://localhost:%d" % config.PORT}
    return {o.lower().rstrip("/") for o in own}


def _allows(allowed: list[str], ours: set[str]) -> bool:
    if "*" in allowed or "http:" in allowed:
        return True
    for word in (w.rstrip("/") for w in allowed):
        if word in ours:
            return True
        if word.endswith(":*") and any(o.startswith(word[:-1]) for o in ours):
            return True
    return False


RELAYED = "%s refuses to be framed by other pages, so FormBench shows it through a loopback relay that lets only FormBench's own window frame it; the app itself is unchanged."


def frame_check(url: str, a: dict | None = None) -> dict:
    r = recipe(a["id"]) if a is not None else None
    if r is not None and (r["frame"] == "proxy" or r["page_once"]):
        notes = []
        if r["frame"] == "proxy":
            notes.append(RELAYED % a["name"])
        return {"state": "ok", "reason": "", "notes": notes}
    base = _bare(url)
    req = urlreq.Request(base, method="GET", headers={"Accept": "text/html", "Sec-Fetch-Dest": "iframe", "Sec-Fetch-Mode": "navigate"})
    opener = urlreq.build_opener(urlreq.ProxyHandler({}))
    try:
        with opener.open(req, timeout=FRAME_WAIT) as reply:
            status, headers = reply.status, reply.headers
    except HTTPError as err:
        status, headers = err.code, err.headers
    except (URLError, OSError, ValueError):
        return {"state": "silent", "reason": "Nothing answers at %s yet." % base, "notes": []}
    notes = []
    if (headers.get("Cross-Origin-Embedder-Policy") or "").strip():
        notes.append("It asks for cross-origin isolation, which a framed window does not get: inside FormBench it runs without shared memory, which is slower for its heaviest work.")
    xfo = (headers.get("X-Frame-Options") or "").strip().lower()
    if xfo in ("deny", "sameorigin") or xfo.startswith("allow-from"):
        return {"state": "refused", "reason": "It sends X-Frame-Options %s, so the browser will not show it inside FormBench." % xfo.upper(), "notes": notes}
    ours = _ours()
    for allowed in _ancestors(headers.get_all("Content-Security-Policy") or []):
        if not _allows(allowed, ours):
            return {"state": "refused", "reason": "Its content security policy allows framing only by %s." % (" ".join(allowed) or "nobody"), "notes": notes}
    if status >= 400:
        return {"state": "error", "reason": "It answers HTTP %d at %s, so there is no window there to show." % (status, base), "notes": notes}
    return {"state": "ok", "reason": "", "notes": notes}


def _address(a: dict, engine: bool, window: bool, run: Run | None, with_claim: bool) -> tuple[str, bool]:
    plain = ""
    if window:
        plain = "http://localhost:%d/" % a["windowPort"]
    elif engine and a["enginePort"]:
        plain = "http://127.0.0.1:%d/" % a["enginePort"]
    if run is not None and run.alive():
        claim = run.claim()
        if claim:
            port = _port_of(claim)
            up = window if port == a["windowPort"] else engine if port == a["enginePort"] else _answers(port, ("127.0.0.1", "::1"))
            return (claim if with_claim else _bare(claim)), up
    return plain, bool(plain)


def _bare(url: str) -> str:
    if SECRET_URL.search(url):
        match = re.match(r"(https?://[^/?#]+)", url)
        return match.group(1) + "/" if match else ""
    return url.split("#", 1)[0]


def _framed(a: dict, address: str, ready: bool, frame: dict | None) -> str:
    port = _port_of(address)
    if not (ready and port and port in (a["enginePort"], a["windowPort"])):
        return address
    if recipe(a["id"])["frame"] != "proxy" and (frame or {}).get("state") != "ok":
        return address
    name = "127.0.0.1" if port == a["enginePort"] else "localhost"
    relay = frame_proxy.ensure(port, frame_ports(), name, a["id"], recipe(a["id"])["own_bridge"])
    if not relay:
        return address
    return re.sub(r"^https?://[^/?#]+", "http://127.0.0.1:%d" % relay, address, count=1)


def entry(a: dict, records: list[dict], with_claim: bool = False, check_frame: bool = True) -> dict:
    engine, window = _probe(a)
    live = _live(a)
    with _lock:
        run = _runs.get(a["id"])
    repo = checkout(a["id"])
    record, exe = installed(a, records)
    direct, ready = _address(live, engine, window, run, with_claim)
    base = _bare(direct)
    frame = None
    if base:
        with _lock:
            frame = _frames.get(base)
        if frame is None and ready and check_frame:
            frame = frame_check(direct, live)
            if frame["state"] == "refused" and run is not None and run.alive() and _port_of(direct) in (live["enginePort"], live["windowPort"]):
                frame = {"state": "ok", "reason": "", "notes": frame["notes"] + [RELAYED % a["name"]]}
            with _lock:
                _frames[base] = frame
    address = _framed(live, direct, ready, frame)
    if not (engine or window):
        with _lock:
            for key in [k for k in _frames if _port_of(k) in (live["enginePort"], live["windowPort"])]:
                _frames.pop(key, None)
        for port in (live["enginePort"], live["windowPort"]):
            _said.pop((a["id"], port), None)
            if port:
                frame_proxy.close(port)
    running = engine or window or bool(run and run.alive())
    why = headless_why(a, exe) if exe is not None and repo is None else ""
    return {
        "product": a["id"],
        "name": a["name"],
        "catalogue_id": table_mod.catalogue_id(a["id"]),
        "ports": {"engine": live["enginePort"], "window": live["windowPort"], "shared_with_formbench": a["shared"]},
        "installed": {"version": record["version"], "channel": record["channel"], "path": record["path"]} if record and exe else None,
        "checkout": str(repo) if repo else "",
        "can_start": bool(repo or exe) and _has_window(a),
        "opens_here": bool(repo) or (exe is not None and not why),
        "why": why,
        "strangers": strangers(a),
        "running": running,
        "version": (_version(live) or _checkout_version(repo if run is not None and run.alive() and run.mode == "window" else None)) if engine or window else "",
        "engine": engine,
        "window": window,
        "started_by_formbench": bool(run and run.alive()),
        "run": run.view() if run else None,
        "address": address,
        "base": _bare(address),
        "outside": direct,
        "studio": recipe(a["id"])["studio"],
        "claim": bool(SECRET_URL.search(address)),
        "ready": ready,
        "frame": frame or {"state": "unknown", "reason": "", "notes": []},
    }


def list_all(with_claim: bool = False) -> list[dict]:
    records = portal.installs()
    return [entry(a, records, with_claim) for a in apps()]


def status(pid: str, with_claim: bool = False) -> dict:
    return entry(app(pid), portal.installs(), with_claim)


def _window_args(launcher: Path) -> tuple[str, ...]:
    try:
        text = launcher.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ()
    found = {m.group(1) for m in BOOT.finditer(text)}
    return ("boot",) if "boot" in found else ("dev",) if "dev" in found else ()


def _playwright_home() -> str:
    home = Path.home()
    if sys.platform == "darwin":
        return str(home / "Library" / "Caches" / "ms-playwright")
    if os.name == "nt":
        return str(Path(os.environ.get("LOCALAPPDATA") or home / "AppData" / "Local") / "ms-playwright")
    return str(Path(os.environ.get("XDG_CACHE_HOME") or home / ".cache") / "ms-playwright")


def held_key(pid: str) -> tuple[int, str]:
    with _lock:
        run = _runs.get(pid)
        if run is None or not run.alive() or run.mode != "headless" or not run.key:
            return 0, ""
        return run.app["enginePort"], run.key


def _env(pid: str) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("FR_", "FB_", "_PYI_", "_MEIPASS")) and k not in ("VIRTUAL_ENV", "PYTHONHOME", "PYTHONPATH")}
    env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    if env.get("PLAYWRIGHT_BROWSERS_PATH", "0") == "0":
        env["PLAYWRIGHT_BROWSERS_PATH"] = _playwright_home()
    venv = os.environ.get("VIRTUAL_ENV")
    if venv:
        env["PATH"] = os.pathsep.join(p for p in env.get("PATH", "").split(os.pathsep) if p and not p.startswith(venv))
    if getattr(sys, "frozen", False):
        for name in ("LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH"):
            if name + "_ORIG" in env:
                env[name] = env.pop(name + "_ORIG")
            else:
                env.pop(name, None)
    prefix = re.sub(r"[^A-Z0-9]", "_", pid.upper())
    for name in ("_ADDR", "_BIND", "_LISTEN"):
        env.pop(prefix + name, None)
    env[prefix + "_HOST"] = "127.0.0.1"
    env[prefix + "_WINDOW_CLAIM_PRINT"] = "1"
    env["BROWSER"] = "none"
    env["NO_COLOR"] = "1"
    env["TERM"] = "dumb"
    return env


def _spawn(argv: list[str], cwd: str, env: dict) -> tuple[subprocess.Popen, int | None]:
    if os.name == "posix":
        import pty

        master, slave = pty.openpty()
        try:
            proc = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=slave, stderr=slave, start_new_session=True, close_fds=True)
        except BaseException:
            os.close(master)
            raise
        finally:
            os.close(slave)
        return proc, master
    flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=flags)
    return proc, None


def _line(run: Run, raw: bytes) -> None:
    text = ANSI.sub("", raw.decode("utf-8", errors="replace")).strip()
    if not text:
        return
    fresh = [url for url in CLAIM.findall(text) if url not in run.claims]
    if run.key_line and run.key_line in text and not run.secret:
        words = text.split(run.key_line, 1)[1].split()
        key = words[0] if words else ""
        if re.fullmatch(r"[A-Za-z0-9_.-]{16,256}", key):
            with _lock:
                run.secret = run.window_path.replace("{key}", key)
            text = text.replace(key, "(withheld)")
    with _lock:
        port = _port_of(fresh[-1]) if fresh and run.mode == "headless" else 0
        if port and port not in (run.app["enginePort"], run.app["windowPort"]):
            run.app = {**run.app, "enginePort": port}
        run.claims.extend(fresh)
        run.lines.append(SECRET.sub(lambda m: m.group(1) + "(withheld)", text))


def _read(run: Run, master: int | None) -> None:
    proc = run.proc
    rest = b""
    while proc is not None:
        try:
            chunk = os.read(master, 8192) if master is not None else proc.stdout.read1(8192)
        except (OSError, ValueError):
            chunk = b""
        if not chunk:
            break
        parts = (rest + chunk).split(b"\n")
        rest = parts.pop()
        for part in parts:
            _line(run, part)
    if rest:
        _line(run, rest)
    if master is not None:
        try:
            os.close(master)
        except OSError:
            pass
    code = proc.wait() if proc is not None else -1
    with _lock:
        run.exit = code
        run.stopping = False
        run.lines.append("FormBench: the process ended with exit code %d." % code)
        _remember()
    if run.image is not None:
        run.image.end()
    if run.app["enginePort"]:
        frame_proxy.close(run.app["enginePort"])


def started_file() -> Path:
    return config.DATA_DIR / ("stage-started-%d.json" % os.getpid())


def _started_files() -> list[Path]:
    return sorted(config.DATA_DIR.glob("stage-started*.json"))


def _birth(pid: int) -> str:
    if pid <= 0:
        return ""
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return ""
        try:
            times = [wintypes.FILETIME() for _ in range(4)]
            if not kernel.GetProcessTimes(handle, *[ctypes.byref(t) for t in times]):
                return ""
            return "%d" % ((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime)
        finally:
            kernel.CloseHandle(handle)
    try:
        text = Path("/proc/%d/stat" % pid).read_text(encoding="utf-8", errors="replace")
        return text.rsplit(")", 1)[1].split()[19]
    except (OSError, IndexError):
        pass
    try:
        done = subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True, timeout=5, check=False,
                              env={**os.environ, "LC_ALL": "C", "TZ": "UTC"})
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.strip() if done.returncode == 0 else ""


def _zombie(pid: int) -> bool:
    if os.name == "nt":
        return False
    try:
        return Path("/proc/%d/stat" % pid).read_text(encoding="utf-8", errors="replace").rsplit(")", 1)[1].split()[0] in ("Z", "X")
    except (OSError, IndexError):
        pass
    try:
        done = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return done.stdout.strip().startswith("Z")


def _owner_lives(owner: object) -> bool:
    if not isinstance(owner, dict) or not isinstance(owner.get("pid"), int):
        return False
    pid, birth = owner["pid"], str(owner.get("birth") or "")
    now = _birth(pid)
    return bool(now) and (not birth or now == birth) and not _zombie(pid)


def _group_alive(pgid: int) -> bool:
    if os.name == "nt" or pgid <= 0:
        return False
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True
    return True


def _remember() -> None:
    with _lock:
        live = [r for r in _runs.values() if r.proc is not None and (r.alive() or _group_alive(r.proc.pid))]
        keep = [{"product": r.id, "pid": r.proc.pid, "birth": r.birth} for r in live]
        keep += [{"product": r.id, "pid": r.image.proc.pid, "birth": _birth(r.image.proc.pid)} for r in live if r.image is not None and r.image.proc is not None]
        path = started_file()
        try:
            if not keep:
                path.unlink(missing_ok=True)
                return
            path.parent.mkdir(parents=True, exist_ok=True)
            part = path.with_name("%s.tmp" % path.name)
            part.write_text(json.dumps({"owner": {"pid": os.getpid(), "birth": _birth(os.getpid())}, "apps": keep}), encoding="utf-8")
            os.replace(part, path)
        except OSError:
            pass


def _end_group(pid: int, birth: str) -> None:
    if os.name == "nt":
        if birth and _birth(pid) == birth:
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, check=False)
        return
    try:
        os.kill(pid, 0)
        leader = True
    except ProcessLookupError:
        leader = False
    except OSError:
        return
    if leader and (not birth or _birth(pid) != birth):
        return
    if not _group_alive(pid):
        return
    try:
        os.killpg(pid, signal.SIGTERM)
    except OSError:
        return
    deadline = time.time() + STOP_WAIT
    while time.time() < deadline and _group_alive(pid):
        time.sleep(0.2)
    if _group_alive(pid):
        try:
            os.killpg(pid, signal.SIGKILL)
        except OSError:
            pass


def reap() -> None:
    for path in _started_files():
        try:
            left = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if isinstance(left, dict) and _owner_lives(left.get("owner")):
            continue
        path.unlink(missing_ok=True)
        found = left.get("apps") if isinstance(left, dict) else left
        items = [(i["pid"], str(i.get("birth") or "")) for i in found if isinstance(i, dict) and isinstance(i.get("pid"), int)] if isinstance(found, list) else []
        for item in items:
            threading.Thread(target=_end_group, args=item, name="stage-reap", daemon=True).start()


def start(pid: str) -> dict:
    a = app(pid)
    with _lock:
        run = _runs.get(pid)
        if run is not None and run.alive():
            return {"started": False, "where": run.where}
    engine, window = _probe(a)
    if engine or window:
        return {"started": False, "where": "already running"}
    if not _has_window(a):
        raise FamilyError(recipe(pid)["none"] or "%s has no window to start." % a["name"])
    held = strangers(a)
    repo = checkout(pid)
    exe = None
    launch = None
    image = None
    if repo is None:
        _record, exe = installed(a, portal.installs())
        if exe is None:
            raise FamilyError("%s is not installed on this computer and has no checkout beside FormBench, so there is nothing to start. Install it with FormPortal." % a["name"])
        program, image = _opened(exe, a)
        launch = engine_launch(program, a) if not headless_why(a, program) else None
    if held and launch is None:
        raise FamilyError("Port %s, where %s listens, is held by another program, not %s, so it was not started. Close that program first." % (" and ".join(str(p) for p in held), a["name"], a["name"]))
    if held and a["enginePort"] in held:
        moved = _free_port(frame_ports())
        if not moved:
            if image is not None:
                image.end()
            raise FamilyError("Port %d, where %s's engine listens, is held by another program and no free port was left to move it to." % (a["enginePort"], a["name"]))
        a = {**a, "enginePort": moved}
        launch = engine_launch(program, a)
    env = _env(pid)
    mode = "window"
    secret, key_line, window_path = "", "", ""
    if repo is not None:
        launcher = _launcher(repo, pid)
        args = _window_args(launcher)
        if os.name == "nt":
            argv = [os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", str(launcher), *args]
        else:
            argv = [str(launcher), *args]
        cwd, where = str(repo), str(repo)
    elif launch is not None:
        argv, cwd, extra = launch
        env.update(extra)
        secret, key_line, window_path = _window_secret(a, env)
        mode, where = "headless", str(exe) if image is not None else argv[0]
    else:
        argv = [str(exe)]
        cwd, where = str(Path.home()), str(exe)
    run = Run(a, mode, argv, where)
    run.secret, run.key_line, run.window_path = secret, key_line, window_path
    run.key = env.get(recipe(pid)["key_env"], "") if recipe(pid)["key_env"] and secret else ""
    run.image = image
    try:
        run.proc, master = _spawn(argv, cwd, env)
    except OSError as exc:
        if image is not None:
            image.end()
        raise FamilyError("%s could not be started: %s" % (a["name"], exc))
    run.birth = _birth(run.proc.pid)
    with _lock:
        _runs[pid] = run
        _remember()
    threading.Thread(target=_read, args=(run, master), name="stage-" + pid, daemon=True).start()
    return {"started": True, "where": where}


def _kill(run: Run) -> None:
    proc = run.proc
    if proc is None or run.exit is not None:
        return
    with _lock:
        run.stopping = True
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True, check=False)
    else:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except OSError:
            pass
        try:
            proc.wait(STOP_WAIT)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except OSError:
                pass
    try:
        proc.wait(STOP_WAIT)
    except subprocess.TimeoutExpired:
        pass


def stop(pid: str) -> dict:
    a = app(pid)
    with _lock:
        run = _runs.get(pid)
    if run is None or not run.alive():
        raise FamilyError("FormBench did not start %s, so it leaves it alone: close it in its own window." % a["name"])
    if not run.stopping:
        with _lock:
            run.stopping = True
        threading.Thread(target=_kill, args=(run,), name="stage-stop-" + pid, daemon=True).start()
    return {"product": pid, "stopping": True}


def stop_all() -> None:
    with _lock:
        alive = [r for r in _runs.values() if r.alive()]
    workers = [threading.Thread(target=_kill, args=(r,), daemon=True) for r in alive]
    for w in workers:
        w.start()
    for w in workers:
        w.join(STOP_WAIT * 2 + 1)
    frame_proxy.close_all()


def open_link(link: str) -> bool:
    if not link.startswith("formai://"):
        return False
    if sys.platform == "darwin":
        argv = ["open", link]
    elif os.name == "nt":
        argv = ["cmd", "/c", "start", "", link]
    else:
        argv = ["xdg-open", link]
    try:
        subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=os.name != "nt")
    except OSError:
        return False
    return True
