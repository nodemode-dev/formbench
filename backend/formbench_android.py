import logging
import os
import socket
import threading
import time
from pathlib import Path
from typing import Any

START_LIMIT = 90.0
PORTS = range(47280, 47300)
_held: dict[str, Any] = {}


def _free_port() -> int:
    for port in (*PORTS, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
            return probe.getsockname()[1]
    raise RuntimeError("no free loopback port")


def _environment(home: str, here: Path, port: int) -> None:
    os.environ.update({
        "HOME": home, "FB_PLATFORM": "android", "FB_ENV": "desktop", "FB_LOCAL": "1", "FB_STRICT_IMPORTS": "1", "FB_BASE_PATH": "/",
        "FB_HOST": "127.0.0.1", "FB_PORT": str(port), "FB_DATA_DIR": str(Path(home) / "FormBench"), "FB_STATIC_DIR": str(here / "formbench_dist"),
        "FB_REPO_DATA_DIR": str(here / "formbench_data"), "FB_NOTICES": str(here / "THIRD-PARTY-NOTICES.txt"),
    })


def _serve(server: Any, failure: list[BaseException]) -> None:
    try:
        server.run()
    except BaseException as err:
        failure.append(err)
        logging.getLogger("formbench").exception("the engine stopped on an error")


def start(home: str, phone: Any) -> str:
    if _held.get("address"):
        return _held["address"]
    here = Path(__file__).resolve().parent
    port = _free_port()
    _environment(home, here, port)

    import uvicorn

    from app.core import agent_keys
    from app.engine import stage_phone
    from app.main import app

    stage_phone.use(phone)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, loop="asyncio", http="h11", ws="wsproto", lifespan="on",
                                           log_level="info", access_log=False))
    failure: list[BaseException] = []
    thread = threading.Thread(target=_serve, args=(server, failure), name="formbench-engine", daemon=True)
    thread.start()
    deadline = time.monotonic() + START_LIMIT
    while not server.started:
        if failure or not thread.is_alive():
            raise RuntimeError(f"it stopped before it answered: {failure[0] if failure else 'no reason given'}")
        if time.monotonic() > deadline:
            raise RuntimeError(f"it did not answer within {int(START_LIMIT)} seconds")
        time.sleep(0.05)
    _held.update(server=server, thread=thread, address=f"http://127.0.0.1:{port}\n{agent_keys.WINDOW_KEY}")
    return _held["address"]
