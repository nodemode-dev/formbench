from collections.abc import Callable
from typing import Any

from app.engine.commands import Ctx

Handler = Callable[..., Any]

NAMES = (
    "report.created",
    "report.verified",
    "report.status",
    "row.updated",
    "release.published",
    "session.finished",
    "result.recorded",
    "proposal.resolved",
)

_handlers: dict[str, list[Handler]] = {name: [] for name in NAMES}


def on(name: str) -> Callable[[Handler], Handler]:
    if name not in _handlers:
        raise KeyError(f"unknown hook {name}; add it to NAMES in app/engine/hooks.py")

    def wrap(fn: Handler) -> Handler:
        _handlers[name].append(fn)
        return fn
    return wrap


def fire(name: str, ctx: Ctx, **kwargs: Any) -> None:
    for fn in _handlers[name]:
        fn(ctx, **kwargs)
