import hmac
import json
import os
import secrets
from pathlib import Path

from app.core import config

WINDOW_HEADER = "x-formbench-window-key"
AGENT_HEADER = "x-formbench-agent-key"
AGENT_KEY = secrets.token_urlsafe(32)
WINDOW_KEY = secrets.token_urlsafe(32)
STATE = {"claimed": False}
OWNER_ONLY = frozenset({"tokens.create", "tokens.revoke", "passkeys.remove", "passkeys.rename", "comments.delete", "roles.set"})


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


def _same(value, key: str) -> bool:
    return isinstance(value, str) and bool(value) and hmac.compare_digest(value.encode("utf-8"), key.encode("utf-8"))


def agent_valid(value) -> bool:
    return _same(value, AGENT_KEY)


def window_valid(value) -> bool:
    return _same(value, WINDOW_KEY)


def claim() -> str | None:
    if STATE["claimed"]:
        return None
    STATE["claimed"] = True
    return WINDOW_KEY
