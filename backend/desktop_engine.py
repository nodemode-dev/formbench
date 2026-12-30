import os
import sys
import threading
import time
from pathlib import Path

IDENTIFIER = "ai.nodemode.formbench"
PRODUCT = "FormBench"


def data_dir() -> Path:
    home = Path.home()
    if sys.platform == "darwin":
        return home / "Library" / "Application Support" / IDENTIFIER
    if os.name == "nt":
        return Path(os.environ.get("APPDATA") or home / "AppData" / "Roaming") / IDENTIFIER
    return Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share") / IDENTIFIER


def resource_dir() -> Path | None:
    if not getattr(sys, "frozen", False):
        return None
    here = Path(sys.executable).resolve().parent
    for candidate in (here.parent / "lib" / PRODUCT, here.parent / "Resources", here):
        if (candidate / "data").is_dir():
            return candidate
    return None


def given(name: str) -> str:
    for key in ("FB_" + name, "FR_" + name):
        value = os.environ.get(key, "").strip()
        if value:
            return value
    return ""


def default(name: str, value: str) -> None:
    if not given(name):
        os.environ["FB_" + name] = value


def defaults() -> None:
    default("ENV", "desktop")
    default("BASE_PATH", "/")
    default("DATA_DIR", str(data_dir()))
    found = resource_dir()
    if found is not None:
        default("REPO_DATA_DIR", str(found / "data"))
        default("STATIC_DIR", str(found / "window"))


def alive(pid: int) -> bool:
    if os.name == "nt":
        import ctypes

        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x00100000, False, pid)
        if not handle:
            return False
        try:
            return kernel.WaitForSingleObject(handle, 0) == 0x102
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def leave() -> None:
    try:
        from app.stage import family

        family.stop_all()
    except Exception:
        pass
    try:
        from app.dock import terminal

        terminal.close_all()
    except Exception:
        pass
    os._exit(0)


def watch_shell(shell: int) -> None:
    while True:
        time.sleep(2)
        if not alive(shell):
            leave()


def watch_stdin() -> None:
    try:
        while sys.stdin.buffer.read(4096):
            pass
    except (AttributeError, OSError, ValueError):
        return
    leave()


def mcp_options(args: list[str]) -> list[str] | None:
    if args[:1] in (["mcp"], ["--mcp"]):
        return args[1:]
    if args[:2] == ["run", "mcp"]:
        return args[2:]
    return None


def main() -> None:
    defaults()
    options = mcp_options(sys.argv[1:])
    if options is not None:
        from app import mcp_stdio

        mcp_stdio.main(options)
        return
    shell = given("PARENT_PID")
    if shell.isdigit():
        threading.Thread(target=watch_shell, args=(int(shell),), daemon=True).start()
    if given("STDIN_WATCH") == "1":
        threading.Thread(target=watch_stdin, daemon=True).start()
    import uvicorn

    from app.main import app

    host = given("HOST") or "127.0.0.1"
    if host not in ("127.0.0.1", "localhost", "::1"):
        sys.exit("the desktop engine only listens on loopback")
    uvicorn.run(app, host=host, port=int(given("PORT") or "8280"), log_level="info", access_log=False)


if __name__ == "__main__":
    main()
