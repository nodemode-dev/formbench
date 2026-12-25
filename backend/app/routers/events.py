import json

import anyio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core import config, events
from app.core.db import new_session
from app.engine import identity

router = APIRouter(tags=["events"])


def _account_of(cookie: str | None) -> int | None:
    if not cookie:
        return None
    db = new_session()
    try:
        found = identity.from_cookie(db, cookie)
        db.commit()
        return found
    finally:
        db.close()


async def _until_closed(ws: WebSocket) -> None:
    while (await ws.receive())["type"] != "websocket.disconnect":
        pass


async def _forward(ws: WebSocket, sub: events.Subscriber, scope: anyio.CancelScope) -> None:
    try:
        while True:
            await ws.send_text(await sub.queue.get())
    except WebSocketDisconnect:
        scope.cancel()


@router.websocket("/api/events")
async def stream(ws: WebSocket) -> None:
    await ws.accept()
    account_id = await anyio.to_thread.run_sync(lambda: _account_of(ws.cookies.get(config.SESSION_COOKIE)))
    hello = json.dumps({"seq": 0, "type": "hello", "version": config.describe()["version"], "signed_in": account_id is not None})
    if account_id is None and not config.OPEN_READ:
        try:
            await ws.send_text(hello)
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            return
    sub = events.subscribe(account_id)
    try:
        await ws.send_text(hello)
        async with anyio.create_task_group() as tasks:
            tasks.start_soon(_forward, ws, sub, tasks.cancel_scope)
            await _until_closed(ws)
            tasks.cancel_scope.cancel()
    except WebSocketDisconnect:
        pass
    finally:
        events.unsubscribe(sub)
