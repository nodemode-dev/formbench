import os
import sys
import threading
import time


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


def watch_shell(shell: int) -> None:
    while True:
        time.sleep(2)
        if not alive(shell):
            os._exit(0)


def main() -> None:
    shell = os.environ.get("FR_PARENT_PID", "")
    if shell.isdigit():
        threading.Thread(target=watch_shell, args=(int(shell),), daemon=True).start()
    import uvicorn

    from app.main import app

    host = os.environ.get("FR_HOST", "127.0.0.1")
    if host not in ("127.0.0.1", "localhost", "::1"):
        sys.exit("the desktop engine only listens on loopback")
    uvicorn.run(app, host=host, port=int(os.environ.get("FR_PORT", "8280")), log_level="info", access_log=False)


if __name__ == "__main__":
    main()
