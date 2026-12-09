import asyncio
import json
import secrets
import time
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from app.core import agent_keys, config, lifecycle
from app.engine.commands import REGISTRY

router = APIRouter(prefix="/api", tags=["agents"])
ASK_SECONDS = 90.0
LIVE_SECONDS = 120.0
WAITING_LIMIT = 3
BUSY = "Another request from an outside agent is already waiting in the FormBench window. Wait for its answer, then retry."
OFFERS = ["deny", "once", "always"]
NOTE_LIMIT = 8
VALUE_LIMIT = 120
WINDOW_ONLY = "Only the FormBench window can answer an agent's request."
DECLINED = "The person declined this request in the FormBench window. Do not retry unless they ask you to."
NO_ANSWER = "Nobody answered the permission prompt in the FormBench window within 90 s. Ask the person to watch the window, then retry."
NO_WINDOW = "The FormBench window is not open, so nobody can approve this change. Ask the person to open FormBench, then retry."
_waiting: dict[str, dict] = {}
_always: set[str] = set()
_seen = {"at": 0.0}


@lifecycle.on_startup(order=30)
def publish_keys() -> None:
    if config.LOCAL:
        agent_keys.publish()


def _window(request: Request) -> None:
    if not config.LOCAL or not agent_keys.window_valid(request.headers.get(agent_keys.WINDOW_HEADER)):
        raise HTTPException(403, WINDOW_ONLY)


def _short(value: Any) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return text if len(text) <= VALUE_LIMIT else text[:VALUE_LIMIT] + "..."


def describe_args(args: dict) -> list[str]:
    lines = [f"{name}: {_short(value)}" for name, value in sorted(args.items())]
    if len(lines) > NOTE_LIMIT:
        return lines[:NOTE_LIMIT] + [f"and {len(lines) - NOTE_LIMIT} more arguments"]
    return lines


def _public(r: dict) -> dict:
    return {k: r[k] for k in ("id", "command", "what", "notes", "offers", "expires")}


def window_live() -> bool:
    return time.monotonic() - _seen["at"] <= LIVE_SECONDS


async def permit(command: str, label: str, args: dict) -> str | None:
    if command in _always:
        return None
    if not window_live():
        return NO_WINDOW
    rid = secrets.token_urlsafe(12)
    request = {"id": rid, "command": command, "what": label, "notes": describe_args(args), "offers": OFFERS,
               "expires": int((time.time() + ASK_SECONDS) * 1000), "event": asyncio.Event(), "answer": None}
    _waiting[rid] = request
    try:
        await asyncio.wait_for(request["event"].wait(), ASK_SECONDS)
    except asyncio.TimeoutError:
        return NO_ANSWER
    finally:
        _waiting.pop(rid, None)
    return None if request["answer"] in ("once", "always") else DECLINED


@router.post("/window/key")
def claim_window_key(request: Request) -> dict:
    if not config.LOCAL or request.headers.get(agent_keys.AGENT_HEADER) is not None:
        raise HTTPException(404, "Not Found")
    key = agent_keys.claim()
    if key is None:
        raise HTTPException(409, "The window key was already given to a window of this engine.")
    return {"key": key, "header": agent_keys.WINDOW_HEADER}


@router.post("/agent/ask")
async def ask(request: Request) -> dict:
    if not config.LOCAL or not agent_keys.agent_valid(request.headers.get(agent_keys.AGENT_HEADER)):
        raise HTTPException(403, "This route takes the outside agent key that FormBench writes for its MCP server.")
    try:
        body = await request.json()
    except ValueError:
        body = {}
    command = body.get("command") if isinstance(body, dict) else None
    args = body.get("args") if isinstance(body, dict) else None
    if not isinstance(command, str) or not command or not isinstance(args, dict):
        raise HTTPException(400, "Body needs a command name and an args object")
    spec = REGISTRY.get(command)
    if spec is None or command in agent_keys.OWNER_ONLY:
        return {"allowed": False, "reason": f"FormBench does not ask the person about {command[:80]} for an outside agent."}
    if len(_waiting) >= WAITING_LIMIT:
        return {"allowed": False, "reason": BUSY}
    refused = await permit(command, f"{spec.label} ({command})", args)
    return {"allowed": refused is None, "reason": refused or ""}


@router.get("/agent/consent")
def consent_state(request: Request) -> dict:
    _window(request)
    _seen["at"] = time.monotonic()
    return {"requests": [_public(r) for r in _waiting.values()], "always": sorted(_always)}


@router.post("/agent/consent/{rid}")
async def consent_answer(rid: str, request: Request) -> dict:
    _window(request)
    try:
        body = await request.json()
    except ValueError:
        body = {}
    reply = body.get("answer") if isinstance(body, dict) else None
    found = _waiting.get(rid)
    if found is None:
        raise HTTPException(404, "That request is no longer waiting")
    if reply not in OFFERS:
        raise HTTPException(400, f"answer is one of {', '.join(OFFERS)}")
    if reply == "always":
        _always.add(found["command"])
    found["answer"] = reply
    _waiting.pop(rid, None)
    found["event"].set()
    return {"ok": True, "id": rid, "answer": reply}
