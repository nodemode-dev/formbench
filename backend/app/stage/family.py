import json
import os
import re
import signal
import socket
import stat
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path
from urllib import request as urlreq
from urllib.error import HTTPError, URLError

from app.core import config
from app.stage import apps as table_mod
from app.stage import portal

CLAIM = re.compile(r"https?://(?:localhost|127\.0\.0\.1|\[::1\]):\d{2,5}/?#claim=[A-Za-z0-9_-]{16,128}")
SECRET = re.compile(r"(#claim=|window-key: |token=)[A-Za-z0-9_.-]{8,}")
ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]|[\x00-\x08\x0b-\x1f\x7f]")
BOOT = re.compile(r"^\s*(?:[\w-]+\|)*(boot|dev)(?:\|[\w-]+)*\)", re.MULTILINE)
ROOT_ENV = ("FB_FAMILY_ROOT", "FR_FAMILY_ROOT")
LOG_MAX = 400
PROBE_WAIT = 0.25
FRAME_WAIT = 2.0
STOP_WAIT = 5.0


class FamilyError(ValueError):
    pass


class Run:
    def __init__(self, app: dict, argv: list[str], where: str) -> None:
        self.id = app["id"]
        self.app = app
        self.argv = argv
        self.where = where
        self.started = time.time()
        self.lines: deque[str] = deque(maxlen=LOG_MAX)
        self.claims: list[str] = []
        self.proc: subprocess.Popen | None = None
        self.exit: int | None = None
        self.stopping = False
        self.birth = ""

    def alive(self) -> bool:
        return self.proc is not None and self.exit is None

    def claim(self) -> str:
        if not self.claims:
            return ""
        for want in (self.app["windowPort"], self.app["enginePort"]):
            for url in self.claims:
                if want and _port_of(url) == want:
                    return url
        return self.claims[-1]

    def view(self) -> dict:
        return {"pid": self.proc.pid if self.proc else 0, "alive": self.alive(), "exit": self.exit, "stopping": self.stopping,
                "where": self.where, "lines": [line for line in list(self.lines)[-8:]]}


_lock = threading.RLock()
_runs: dict[str, Run] = {}
_frames: dict[str, dict] = {}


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
    match = re.match(r"https?://[^/#]*:(\d+)", url)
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
    exe = _guess_installed(a["id"], a["name"])
    if exe is not None:
        return record or {"product": a["id"], "channel": "", "version": "", "path": str(exe)}, exe
    return record, None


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


def _probe(a: dict) -> tuple[bool, bool]:
    return _answers(a["enginePort"], ("127.0.0.1",)), _answers(a["windowPort"], ("127.0.0.1", "::1"))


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


def frame_check(url: str) -> dict:
    base = url.split("#", 1)[0]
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
            return (claim if with_claim else claim.split("#", 1)[0]), up
    return plain, bool(plain)


def entry(a: dict, records: list[dict], with_claim: bool = False, check_frame: bool = True) -> dict:
    engine, window = _probe(a)
    with _lock:
        run = _runs.get(a["id"])
    repo = checkout(a["id"])
    record, exe = installed(a, records)
    address, ready = _address(a, engine, window, run, with_claim)
    base = address.split("#", 1)[0]
    frame = None
    if base:
        with _lock:
            frame = _frames.get(base)
        if frame is None and ready and check_frame:
            frame = frame_check(base)
            with _lock:
                _frames[base] = frame
    if not (engine or window):
        with _lock:
            for key in [k for k in _frames if _port_of(k) in (a["enginePort"], a["windowPort"])]:
                _frames.pop(key, None)
    running = engine or window or bool(run and run.alive())
    return {
        "product": a["id"],
        "name": a["name"],
        "catalogue_id": table_mod.catalogue_id(a["id"]),
        "ports": {"engine": a["enginePort"], "window": a["windowPort"], "shared_with_formbench": a["shared"]},
        "installed": {"version": record["version"], "channel": record["channel"], "path": record["path"]} if record and exe else None,
        "checkout": str(repo) if repo else "",
        "can_start": bool(repo or exe),
        "running": running,
        "engine": engine,
        "window": window,
        "started_by_formbench": bool(run and run.alive()),
        "run": run.view() if run else None,
        "address": address,
        "claim": "#claim=" in address,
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


def _env(pid: str) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("FR_", "FB_")) and k not in ("VIRTUAL_ENV", "PYTHONHOME", "PYTHONPATH")}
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
    with _lock:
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


def started_file() -> Path:
    return config.DATA_DIR / "stage-started.json"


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
        done = subprocess.run(["ps", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.strip() if done.returncode == 0 else ""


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
        keep = [{"product": r.id, "pid": r.proc.pid, "birth": r.birth} for r in _runs.values()
                if r.proc is not None and (r.alive() or _group_alive(r.proc.pid))]
    path = started_file()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_name("%s.%d.tmp" % (path.name, os.getpid()))
        part.write_text(json.dumps(keep), encoding="utf-8")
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
    path = started_file()
    try:
        left = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    path.unlink(missing_ok=True)
    items = [(int(i["pid"]), str(i.get("birth") or "")) for i in left if isinstance(i, dict) and isinstance(i.get("pid"), int)] if isinstance(left, list) else []
    workers = [threading.Thread(target=_end_group, args=item, name="stage-reap", daemon=True) for item in items]
    for w in workers:
        w.start()


def start(pid: str) -> dict:
    a = app(pid)
    with _lock:
        run = _runs.get(pid)
        if run is not None and run.alive():
            return {"started": False, "where": run.where}
    engine, window = _probe(a)
    if engine or window:
        return {"started": False, "where": "already running"}
    repo = checkout(pid)
    if repo is not None:
        launcher = _launcher(repo, pid)
        args = _window_args(launcher)
        if os.name == "nt":
            argv = [os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", str(launcher), *args]
        else:
            argv = [str(launcher), *args]
        cwd, where = str(repo), str(repo)
    else:
        _record, exe = installed(a, portal.installs())
        if exe is None:
            raise FamilyError("%s is not installed on this computer and has no checkout beside FormBench, so there is nothing to start. Install it with FormPortal." % a["name"])
        argv = [str(exe)]
        cwd, where = str(Path.home()), str(exe)
    run = Run(a, argv, where)
    try:
        run.proc, master = _spawn(argv, cwd, _env(pid))
    except OSError as exc:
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
