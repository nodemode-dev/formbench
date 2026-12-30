import asyncio
import json
import re
import secrets
import time
from typing import Any

import anyio
from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect

from app.core import agent_keys, config
from app.dock import chat, programs, terminal

router = APIRouter(prefix="/api/dock", tags=["dock"])
TICKET_SECONDS = 30.0
CHAT = "chat"
SESSION_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,99}")
WINDOW_ONLY = "Only the FormBench window can use the agent dock."
GONE = "That terminal is closed."
_tickets: dict[str, tuple[str, float]] = {}


def _window(request: Request) -> None:
    if not config.LOCAL or config.ANDROID or not agent_keys.window_valid(request.headers.get(agent_keys.WINDOW_HEADER)):
        raise HTTPException(403, WINDOW_ONLY)


def _number(body: dict, name: str, usual: int) -> int:
    value = body.get(name)
    return value if isinstance(value, int) and not isinstance(value, bool) else usual


async def _body(request: Request) -> dict:
    try:
        body = await request.json()
    except ValueError:
        body = None
    return body if isinstance(body, dict) else {}


async def _run(work: Any) -> Any:
    try:
        return await anyio.to_thread.run_sync(work)
    except KeyError:
        raise HTTPException(404, GONE) from None
    except terminal.TerminalError as exc:
        raise HTTPException(409, str(exc)) from None


@router.get("/agents")
async def agents(request: Request) -> dict:
    _window(request)
    return await _run(programs.report)


@router.get("/terminals")
def terminals(request: Request) -> dict:
    _window(request)
    return {"terminals": [s.describe() for s in list(terminal.SESSIONS.values())]}


@router.post("/terminals")
async def open_terminal(request: Request) -> dict:
    _window(request)
    body = await _body(request)
    kind, cols, rows = body.get("kind"), _number(body, "cols", 100), _number(body, "rows", 24)
    prompt = body.get("prompt") if isinstance(body.get("prompt"), str) else None
    resume = body.get("resume")
    if resume is not None and (kind != "claude" or not isinstance(resume, str) or not SESSION_ID.fullmatch(resume)):
        raise HTTPException(422, "That is not a conversation Claude Code can go on with")
    if kind == "shell":
        made = await _run(lambda: terminal.open_shell(cols, rows))
    elif kind in programs.KINDS:
        made = await _run(lambda: programs.open_agent(kind, cols, rows, prompt, resume))
    else:
        raise HTTPException(422, "There is no such program in the agent dock")
    return made.describe()


@router.post("/install")
async def install(request: Request) -> dict:
    _window(request)
    body = await _body(request)
    kind, cols, rows = body.get("kind"), _number(body, "cols", 100), _number(body, "rows", 24)
    if kind not in programs.KINDS:
        raise HTTPException(422, "There is no such program in the agent dock")
    return (await _run(lambda: programs.install_tab(kind, cols, rows))).describe()


@router.get("/chat")
async def chat_status(request: Request) -> dict:
    _window(request)
    return await _run(chat.status)


@router.post("/chat/{act}")
async def chat_act(act: str, request: Request) -> dict:
    _window(request)
    body = await _body(request)
    if act == "start":
        return await _run(lambda: chat.start(str(body.get("mode") or "ask"), body.get("fresh") is True))
    if act == "send":
        return await _run(lambda: chat.send(str(body.get("text") or "")))
    if act == "stop":
        return await _run(chat.stop)
    if act == "answer":
        if not chat.answer(str(body.get("id") or ""), body.get("allow") is True):
            raise HTTPException(404, "That question is no longer waiting.")
        return {"answered": True}
    if act == "ticket":
        return {"ticket": _ticket(CHAT)}
    raise HTTPException(404, "There is no such step in the chat")


@router.post("/terminals/{sid}/restart")
async def restart_terminal(sid: str, request: Request) -> dict:
    _window(request)
    return (await _run(lambda: terminal.restart(sid))).describe()


@router.post("/terminals/{sid}/close")
async def close_terminal(sid: str, request: Request) -> dict:
    _window(request)
    await _run(lambda: terminal.close(sid))
    return {"closed": sid}


def _ticket(sid: str) -> str:
    now = time.monotonic()
    for old in [key for key, (_sid, at) in list(_tickets.items()) if now - at > TICKET_SECONDS]:
        _tickets.pop(old, None)
    value = secrets.token_urlsafe(24)
    _tickets[value] = (sid, now)
    return value


@router.post("/terminals/{sid}/ticket")
def ticket(sid: str, request: Request) -> dict:
    _window(request)
    if sid not in terminal.SESSIONS:
        raise HTTPException(404, GONE)
    return {"ticket": _ticket(sid)}


def spend(value: str, sid: str) -> bool:
    held = _tickets.pop(value, None)
    return held is not None and held[0] == sid and time.monotonic() - held[1] <= TICKET_SECONDS


async def _outbound(ws: WebSocket, session: terminal.Session, queue: asyncio.Queue, backlog: str) -> None:
    await ws.send_text(json.dumps({"type": "hello"}))
    if backlog:
        await ws.send_text(json.dumps({"type": "data", "data": backlog}))
    if not session.alive:
        await ws.send_text(json.dumps({"type": "exit"}))
    while True:
        text = await queue.get()
        await ws.send_text(json.dumps({"type": "exit"} if text is None else {"type": "data", "data": text}))


@router.websocket("/terminals/{sid}/socket")
async def attach(ws: WebSocket, sid: str, ticket: str = "") -> None:
    session = terminal.SESSIONS.get(sid)
    if not config.LOCAL or not spend(ticket, sid) or session is None:
        await ws.close(code=4403)
        return
    await ws.accept()
    queue: asyncio.Queue = asyncio.Queue()
    backlog = session.scrollback()
    session.subscribers.add(queue)
    sender = asyncio.create_task(_outbound(ws, session, queue, backlog))
    try:
        while True:
            try:
                message = json.loads(await ws.receive_text())
            except ValueError:
                continue
            if not isinstance(message, dict):
                continue
            if message.get("type") == "input" and isinstance(message.get("data"), str):
                await anyio.to_thread.run_sync(terminal.write, session, message["data"])
            elif message.get("type") == "resize":
                terminal.resize(session, _number(message, "cols", session.cols), _number(message, "rows", session.rows))
    except WebSocketDisconnect:
        pass
    finally:
        session.subscribers.discard(queue)
        sender.cancel()


async def _events(ws: WebSocket, queue: asyncio.Queue) -> None:
    while True:
        await ws.send_text(json.dumps(await queue.get()))


@router.websocket("/chat/socket")
async def chat_socket(ws: WebSocket, ticket: str = "") -> None:
    if not config.LOCAL or not spend(ticket, CHAT):
        await ws.close(code=4403)
        return
    await ws.accept()
    queue = chat.follow()
    sender = asyncio.create_task(_events(ws, queue))
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        chat.AGENT.subscribers.discard(queue)
        sender.cancel()
