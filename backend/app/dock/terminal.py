import asyncio
import os
import shutil
import threading
import uuid
from collections import deque
from pathlib import Path
from typing import Any

from app.core import lifecycle
from app.dock import agent_lookup

SCROLLBACK = 256 * 1024
QUEUE_MAX = 4000
TABS_MAX = 24
MARK = "FORMBENCH_TERMINAL"
KEPT = frozenset({"DATA_DIR", "PORT", "ENV", "BASE_PATH", "REPO_DATA_DIR", "STATIC_DIR", "DATABASE_URL", "LOCAL", "SITE_URL", "PARITY_URL", "OWNER_HANDLE",
                  "FAMILY_ROOT"})


class TerminalError(Exception):
    pass


class Session:
    def __init__(self, sid: str, title: str, cwd: str, argv: list[str], env: dict[str, str], kind: str, cols: int, rows: int) -> None:
        self.id = sid
        self.title = title
        self.cwd = cwd
        self.argv = argv
        self.env = env
        self.kind = kind
        self.cols, self.rows = clamp(cols, rows)
        self.proc: Any = None
        self.chunks: deque[str] = deque()
        self.size = 0
        self.alive = True
        self.gen = 0
        self.subscribers: set[asyncio.Queue] = set()
        self.lock = threading.Lock()

    def describe(self) -> dict:
        return {"id": self.id, "title": self.title, "cwd": self.cwd, "alive": self.alive, "kind": self.kind}

    def keep(self, text: str) -> None:
        with self.lock:
            self.chunks.append(text)
            self.size += len(text)
            while self.size > SCROLLBACK and len(self.chunks) > 1:
                self.size -= len(self.chunks.popleft())

    def scrollback(self) -> str:
        with self.lock:
            return "".join(self.chunks)


SESSIONS: dict[str, Session] = {}
_loop: asyncio.AbstractEventLoop | None = None


@lifecycle.on_startup(order=70)
async def _bind() -> None:
    global _loop
    _loop = asyncio.get_running_loop()


def clamp(cols: int, rows: int) -> tuple[int, int]:
    return max(10, min(int(cols), 1000)), max(4, min(int(rows), 500))


def private(name: str) -> bool:
    if name.startswith(("_PYI_", "_MEIPASS")):
        return True
    return name.startswith(("FB_", "FR_")) and name[3:] not in KEPT


def base_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not private(k)}
    env.update({"TERM": "xterm-256color", "COLORTERM": "truecolor", MARK: "1"})
    return env


def login_shell() -> list[str]:
    if os.name == "nt":
        given = os.environ.get("COMSPEC", "").strip().strip('"')
        if given and os.path.isfile(given):
            return [given]
        return [shutil.which("powershell.exe") or "cmd.exe"]
    return [agent_lookup.login_shell(), "-l"]


def _program() -> Any:
    try:
        if os.name == "nt":
            from winpty import PtyProcess
        else:
            from ptyprocess import PtyProcessUnicode as PtyProcess
    except ImportError:
        raise TerminalError("The terminal's parts are not installed. Run ./formbench install once, then start FormBench again.") from None
    return PtyProcess


def in_loop(work: Any, *given: Any) -> None:
    if _loop is not None and not _loop.is_closed():
        _loop.call_soon_threadsafe(work, *given)


def _deliver(session: Session, text: str | None) -> None:
    for queue in list(session.subscribers):
        if text is None or queue.qsize() < QUEUE_MAX:
            queue.put_nowait(text)


def _send(session: Session, text: str | None) -> None:
    if _loop is not None and not _loop.is_closed():
        _loop.call_soon_threadsafe(_deliver, session, text)


def _take(session: Session, gen: int, text: str) -> None:
    if session.gen == gen:
        session.keep(text)
        _deliver(session, text)


def _pump(session: Session, proc: Any, gen: int) -> None:
    while True:
        try:
            text = proc.read(65536)
        except (EOFError, OSError):
            break
        if session.gen != gen:
            break
        if text and _loop is not None and not _loop.is_closed():
            _loop.call_soon_threadsafe(_take, session, gen, text)
    if session.gen == gen:
        session.alive = False
        _send(session, None)
    try:
        proc.close(force=True)
    except Exception:
        return


def _spawn(session: Session) -> None:
    where = session.cwd if os.path.isdir(session.cwd) else str(Path.home())
    try:
        proc = _program().spawn(session.argv, cwd=where, env=session.env, dimensions=(session.rows, session.cols))
    except (OSError, ValueError) as exc:
        raise TerminalError(f"{session.title} could not be started: {exc}") from None
    session.proc = proc
    session.alive = True
    threading.Thread(target=_pump, args=(session, proc, session.gen), name=f"pty-{session.id}-{session.gen}", daemon=True).start()


def open_session(title: str, argv: list[str], env: dict[str, str], cwd: str, kind: str, cols: int, rows: int, first: str = "") -> Session:
    if len(SESSIONS) >= TABS_MAX:
        raise TerminalError(f"{TABS_MAX} terminals are open. Close one first.")
    session = Session(uuid.uuid4().hex, title, cwd, argv, env, kind, cols, rows)
    if first:
        session.keep(first)
    _spawn(session)
    SESSIONS[session.id] = session
    return session


def open_shell(cols: int, rows: int) -> Session:
    taken = {s.title for s in SESSIONS.values()}
    title = next(f"Terminal {n}" for n in range(1, TABS_MAX + 2) if f"Terminal {n}" not in taken)
    return open_session(title, login_shell(), agent_lookup.shell_env(base_env()), str(Path.home()), "shell", cols, rows)


def _end(proc: Any) -> None:
    try:
        proc.terminate(force=True)
    except Exception:
        return


def restart(sid: str) -> Session:
    session = SESSIONS[sid]
    old = session.proc
    session.gen += 1
    _end(old)
    with session.lock:
        session.chunks.clear()
        session.size = 0
    _send(session, "\x1bc")
    _spawn(session)
    return session


def write(session: Session, data: str) -> None:
    if session.alive and session.proc is not None:
        try:
            session.proc.write(data)
        except (OSError, EOFError):
            return


def resize(session: Session, cols: int, rows: int) -> None:
    session.cols, session.rows = clamp(cols, rows)
    if session.alive and session.proc is not None:
        try:
            session.proc.setwinsize(session.rows, session.cols)
        except (OSError, EOFError):
            return


def close(sid: str) -> None:
    session = SESSIONS.pop(sid, None)
    if session is None:
        return
    session.gen += 1
    session.alive = False
    _end(session.proc)
    _send(session, None)


@lifecycle.on_shutdown
def close_all() -> None:
    ending = [threading.Thread(target=close, args=(sid,), daemon=True) for sid in list(SESSIONS)]
    for worker in ending:
        worker.start()
    for worker in ending:
        worker.join(3)


def running(kind: str) -> Session | None:
    return next((s for s in SESSIONS.values() if s.kind == kind and s.alive), None)
