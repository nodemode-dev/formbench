import asyncio
import json
import threading
from dataclasses import dataclass, field
from typing import Any

_loop: asyncio.AbstractEventLoop | None = None
_subscribers: set["Subscriber"] = set()
_lock = threading.Lock()
_seq = 0


@dataclass(eq=False)
class Subscriber:
    account_id: int | None
    queue: asyncio.Queue = field(default_factory=asyncio.Queue)


def bind(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def _deliver(message: str, audience: int | None) -> None:
    for sub in list(_subscribers):
        if audience is not None and sub.account_id != audience:
            continue
        if sub.queue.qsize() < 2000:
            sub.queue.put_nowait(message)


def publish(kind: str, /, audience: int | None = None, **payload: Any) -> None:
    global _seq
    with _lock:
        _seq += 1
        message = json.dumps({"seq": _seq, "type": kind, **payload}, default=str)
    loop = _loop
    if loop is None or loop.is_closed():
        return
    try:
        running = asyncio.get_running_loop()
    except RuntimeError:
        running = None
    if running is loop:
        _deliver(message, audience)
    else:
        loop.call_soon_threadsafe(_deliver, message, audience)


def subscribe(account_id: int | None) -> Subscriber:
    sub = Subscriber(account_id)
    _subscribers.add(sub)
    return sub


def unsubscribe(sub: Subscriber) -> None:
    _subscribers.discard(sub)


def rebind(sub: Subscriber, account_id: int | None) -> None:
    sub.account_id = account_id
