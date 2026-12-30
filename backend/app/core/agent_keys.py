import hashlib
import hmac
import json
import os
import re
import secrets
import sys
from pathlib import Path

from app.core import config

WINDOW_HEADER = "x-formbench-window-key"
AGENT_HEADER = "x-formbench-agent-key"
AGENT_KEY = secrets.token_urlsafe(32)
WINDOW_KEY = secrets.token_urlsafe(32)
STDOUT_ENV = "FB_WINDOW_KEY_STDOUT"
CLAIM_ENV = "FB_CLAIM_CODE"
WINDOW_URL_ENV = "FB_WINDOW_URL"
LINE = "formbench-window-key: "
LOCAL_WINDOW = re.compile(r"^http://(?:localhost|127\.0\.0\.1):\d{1,5}(?:/[A-Za-z0-9_./-]*)?\Z")
CODE_MAX = 200
TERMINAL_ONLY = "formbench: the window's claim link is printed only to a terminal; start the engine from one, or set FB_CLAIM_CODE."
OWNER_ONLY = frozenset({"tokens.create", "tokens.revoke", "passkeys.remove", "passkeys.rename", "comments.delete", "roles.set", "parity.propose",
                        "submissions.export", "submissions.send", "reviews.queue", "reviews.decide", "reviews.who", "reviews.setup"})
CONFIRMED = frozenset({"submissions.send", "reviews.queue", "reviews.decide", "reviews.setup"})
AGENT_SCOPES = frozenset({"read", "test", "report"})
AGENT_ROLE = "tester"


def folder() -> Path:
    return config.DATA_DIR / "agent"


def key_file() -> Path:
    return folder() / "agent.key"


def engine_file() -> Path:
    return folder() / "engine.json"


def _write_private(path: Path, text: str) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    part = path.with_name(f"{path.name}.part-{os.getpid()}")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(part, path)


def publish() -> None:
    _write_private(key_file(), AGENT_KEY)
    _write_private(engine_file(), json.dumps({"port": config.PORT, "base": config.BASE_PATH, "pid": os.getpid()}))


def running_engine() -> tuple[str, str] | None:
    """The address and agent key the running engine wrote, or None. Whether it still answers is the caller's to find out."""
    try:
        found = json.loads(engine_file().read_text(encoding="utf-8"))
        key = key_file().read_text(encoding="utf-8").strip()
        port = int(found["port"])
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return f"http://127.0.0.1:{port}{found.get('base') or ''}", key


def _same(value, key: str) -> bool:
    return isinstance(value, str) and bool(value) and hmac.compare_digest(value.encode("utf-8"), key.encode("utf-8"))


def agent_valid(value) -> bool:
    return _same(value, AGENT_KEY)


def window_valid(value) -> bool:
    return _same(value, WINDOW_KEY)


def _digest(code: str) -> bytes:
    return hashlib.sha256(code.encode("utf-8")).digest()


def _launcher_code() -> dict:
    given = config.pop(CLAIM_ENV)
    code = given or secrets.token_urlsafe(24)
    return {"digest": _digest(code), "code": code, "given": bool(given)}


CLAIM = _launcher_code()


def stdout_mode() -> bool:
    return config.raw(STDOUT_ENV) == "1"


def set_claim_code(code: str) -> None:
    CLAIM.update({"digest": _digest(code), "code": "", "given": True})


def claim_ok(code) -> bool:
    """The launcher's code, compared as SHA-256 digests in constant time. Nobody else gets the window key."""
    if not isinstance(code, str) or not code or len(code) > CODE_MAX:
        return False
    return hmac.compare_digest(_digest(code), CLAIM["digest"])


def spend() -> None:
    """A claim code works once: after it, a stolen copy of the link gets nothing. A reload keeps the key in sessionStorage."""
    CLAIM["digest"] = _digest(secrets.token_urlsafe(32))


def window_url() -> str:
    url = (config.raw(WINDOW_URL_ENV) or "").rstrip("/") or config.PUBLIC_URL.rstrip("/")
    return url if LOCAL_WINDOW.match(url) else f"http://127.0.0.1:{config.FRONTEND_PORT}{config.BASE_PATH}"


def _terminal(stream) -> bool:
    try:
        return bool(stream.isatty())
    except (AttributeError, ValueError):
        return False


def announce(stream=None) -> None:
    """Hand the window key to the desktop shell on stdout, or print the claim link once, only to a terminal."""
    out = stream or sys.stdout
    code = CLAIM.pop("code", "")
    if out is None:
        return
    if stdout_mode():
        out.write(LINE + WINDOW_KEY + "\n")
    elif code and not CLAIM["given"]:
        out.write(f"formbench: open the window at {window_url()}/#claim={code}\n" if _terminal(out) else TERMINAL_ONLY + "\n")
    out.flush()
