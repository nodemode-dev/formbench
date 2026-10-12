from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from typing import Any

from starlette.routing import BaseRoute

Hook = Callable[[], Any | Awaitable[Any]]

STARTUP: list[tuple[int, Hook]] = []
SHUTDOWN: list[Hook] = []
CONTEXTS: list[Callable[[], AbstractAsyncContextManager]] = []
ROUTES: list[BaseRoute] = []


def on_startup(order: int = 50) -> Callable[[Hook], Hook]:
    def wrap(fn: Hook) -> Hook:
        STARTUP.append((order, fn))
        return fn
    return wrap


def on_shutdown(fn: Hook) -> Hook:
    SHUTDOWN.append(fn)
    return fn


def context(fn: Callable[[], AbstractAsyncContextManager]) -> Callable[[], AbstractAsyncContextManager]:
    CONTEXTS.append(fn)
    return fn


def route(r: BaseRoute) -> BaseRoute:
    ROUTES.append(r)
    return r
