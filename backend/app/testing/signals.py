from typing import Any

from app.engine.commands import Ctx


class Relay:
    def __init__(self, ctx: Ctx):
        self._ctx = ctx

    def __getattr__(self, name: str) -> Any:
        return getattr(self._ctx, name)

    def emit(self, event: str, /, audience: int | None = None, **payload: Any) -> None:
        self._ctx.events.append((event, audience, payload))


def relay(ctx: Ctx) -> Any:
    return ctx if isinstance(ctx, Relay) else Relay(ctx)
