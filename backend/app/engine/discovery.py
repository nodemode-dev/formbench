import importlib
import logging
import pkgutil
from types import ModuleType

from app.core import config

log = logging.getLogger("formranker.discovery")
FAILED: dict[str, str] = {}


def _load(package: str, prefix: str = "") -> list[ModuleType]:
    pkg = importlib.import_module(package)
    loaded: list[ModuleType] = []
    for info in sorted(pkgutil.iter_modules(pkg.__path__), key=lambda i: i.name):
        if prefix and not info.name.startswith(prefix):
            continue
        name = f"{package}.{info.name}"
        try:
            loaded.append(importlib.import_module(name))
        except Exception as exc:
            if config.STRICT_IMPORTS:
                raise
            FAILED[name] = f"{type(exc).__name__}: {exc}"
            log.exception("skipped %s while loading", name)
    return loaded


def load_commands() -> list[ModuleType]:
    return _load("app.engine", "cmd_")


def load_routers() -> list[ModuleType]:
    return [m for m in _load("app.routers") if hasattr(m, "router")]
