import asyncio
import json
import re
import secrets
import time
import unicodedata
from typing import Any

import anyio
from fastapi import APIRouter, HTTPException, Request

from app.auth import local
from app.core import agent_keys, config, lifecycle
from app.engine import commands
from app.engine.commands import REGISTRY
from app.routers.commands import run_command
from app.submissions import confirm as confirming

router = APIRouter(prefix="/api", tags=["agents"])
ASK_SECONDS = 90.0
LIVE_SECONDS = 120.0
WAITING_LIMIT = 3
BUSY = "Another request from an outside agent is already waiting in the FormBench window. Wait for its answer, then retry."
OFFERS = ["deny", "once", "always"]
NAME = re.compile(r"^[a-z][a-z0-9_]{0,39}\Z")
VALUE_LIMIT = 2000
SHOWN_LIMIT = 8000
PROSE = frozenset({"note", "summary", "transcript"})
PROSE_SHOWN = 500
MORE = " and {n:,} more characters, kept with the session on this computer"
HIDDEN_CATEGORIES = frozenset({"Cc", "Cf", "Co", "Cs", "Cn", "Zl", "Zp", "Zs", "Mn", "Me"})
BLANK_LOOKING = frozenset({"\u2800", "\u3164", "\u115f", "\u1160", "\uffa0"})
NO_CLAIM = ("This window was not opened from the claim link that FormBench printed in the terminal that started the engine. "
            "Open that link, or restart the engine from a terminal to get a new one.")
ODD_NAME = "FormBench refused this call: an argument name is not a plain lower-case identifier."
TOO_LONG = ("FormBench refused this call: its arguments are too long to show in full in the permission prompt ({size} characters; "
            "at most {each} per argument and {total} in all). Split the work into smaller calls.")
WINDOW_ONLY = "Only the FormBench window can answer an agent's request."
DECLINED = "The person declined this request in the FormBench window. Do not retry unless they ask you to."
NO_ANSWER = "Nobody answered the permission prompt in the FormBench window within 90 s. Ask the person to watch the window, then retry."
NO_WINDOW = "The FormBench window is not open, so nobody can approve this change. Ask the person to open FormBench, then retry."
_waiting: dict[str, dict] = {}
_always: set[str] = set()
_seen: dict[str, float | None] = {"at": None}


@lifecycle.on_startup(order=30)
def publish_keys() -> None:
    if config.LOCAL:
        agent_keys.publish()
        agent_keys.announce()


def _window(request: Request) -> None:
    if not config.LOCAL or not agent_keys.window_valid(request.headers.get(agent_keys.WINDOW_HEADER)):
        raise HTTPException(403, WINDOW_ONLY)


def visible(text: str) -> str:
    """Escape control, format, separator, combining and blank-looking characters (all but the plain space) so a value cannot hide, stack over or reorder what the prompt shows."""
    return "".join(f"\\u{ord(c):04x}" if c != " " and (unicodedata.category(c) in HIDDEN_CATEGORIES or c in BLANK_LOOKING) else c for c in text)


def shown(value: Any) -> str:
    return visible(json.dumps(value, ensure_ascii=False, default=str))


def check_args(spec: commands.Spec, args: dict) -> str | None:
    """Refuse odd or unknown argument names, and values the command's schema rejects, before anyone is asked."""
    if not all(isinstance(name, str) and NAME.match(name) for name in args):
        return ODD_NAME
    try:
        commands.check_params(spec, args)
    except commands.CommandError as exc:
        return f"FormBench refused this call: {exc}"
    return None


def described(name: str, value: Any) -> str:
    line = f"{name}: {shown(value)}"
    if len(line) <= VALUE_LIMIT or name not in PROSE or not isinstance(value, str) or len(value) <= PROSE_SHOWN:
        return line
    size = PROSE_SHOWN
    while len(line) > VALUE_LIMIT and size:
        line = f"{name}: {shown(value[:size])}{MORE.format(n=len(value) - size)}"
        size //= 2
    return line


def describe_args(args: dict) -> list[str] | str:
    """Every argument in full, one line each, or a refusal when they cannot all be shown. A long note, summary or log is shown by its beginning and says how much follows."""
    lines = [described(name, value) for name, value in sorted(args.items())]
    longest = max((len(line) for line in lines), default=0)
    total = sum(len(line) for line in lines)
    if longest > VALUE_LIMIT or total > SHOWN_LIMIT:
        return TOO_LONG.format(size=max(longest, total), each=VALUE_LIMIT, total=SHOWN_LIMIT)
    return lines


def offers(free_text: bool) -> list[str]:
    return ["deny", "once"] if free_text else list(OFFERS)


def _public(r: dict) -> dict:
    return {k: r[k] for k in ("id", "command", "what", "notes", "offers", "expires", "owner", "title", "yes")}


def window_live() -> bool:
    """True only after the window has polled, and recently. The monotonic clock starts near zero at boot, so "never" is not 0.0."""
    seen = _seen["at"]
    return seen is not None and time.monotonic() - seen <= LIVE_SECONDS


async def permit(command: str, label: str, args: dict, free_text: bool = False) -> str | None:
    if command in _always and not free_text:
        return None
    notes = describe_args(args)
    if isinstance(notes, str):
        return notes
    if not window_live():
        return NO_WINDOW
    return await _ask({"command": command, "what": label, "notes": notes, "offers": offers(free_text), "owner": False, "title": "", "yes": ""})


async def _ask(question: dict) -> str | None:
    rid = secrets.token_urlsafe(12)
    request = {**question, "id": rid, "expires": int((time.time() + ASK_SECONDS) * 1000), "event": asyncio.Event(), "answer": None}
    _waiting[rid] = request
    try:
        await asyncio.wait_for(request["event"].wait(), ASK_SECONDS)
    except asyncio.TimeoutError:
        return NO_ANSWER
    finally:
        _waiting.pop(rid, None)
    return None if request["answer"] in ("once", "always") else DECLINED


@router.post("/window/key")
async def claim_window_key(request: Request) -> dict:
    if not config.LOCAL or agent_keys.stdout_mode():
        raise HTTPException(404, "Not Found")
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not agent_keys.claim_ok(body.get("code") if isinstance(body, dict) else None):
        raise HTTPException(403, NO_CLAIM)
    agent_keys.spend()
    return {"key": agent_keys.WINDOW_KEY, "header": agent_keys.WINDOW_HEADER}


async def _agent_body(request: Request) -> tuple[str, dict, dict]:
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
    return command, args, body


@router.post("/agent/run")
async def run_for_agent(request: Request) -> dict:
    """The outside agent's call, run here once the person said yes, so the window sees what it changes and an app it opens belongs to this engine."""
    command, args, body = await _agent_body(request)
    spec = REGISTRY.get(command)
    if spec is None or command in agent_keys.OWNER_ONLY:
        return {"allowed": False, "reason": "FormBench does not run that command for an outside agent."}
    if spec.mutates:
        answer = await ask(request)
        if not answer["allowed"]:
            return answer
    client = body.get("client") if isinstance(body.get("client"), str) else ""
    ident = local.agent(client[:80] or "stdio", confirmed=spec.mutates)
    status, ran = await run_command(command, args, ident)
    return {"allowed": True, "reason": "", "status": status, "result": ran.get("result"), "error": ran.get("error", "")}


@router.post("/agent/confirm")
async def confirm(request: Request) -> dict:
    """The command line asks the owner here, in the open window, before it sends or signs anything. An answer covers one call."""
    command, args, _body = await _agent_body(request)
    if command not in agent_keys.CONFIRMED:
        return {"allowed": False, "window": True, "reason": "FormBench does not ask the person about that command."}
    if not window_live():
        return {"allowed": False, "window": False, "reason": NO_WINDOW}
    refused = check_args(REGISTRY[command], args)
    if refused:
        return {"allowed": False, "window": True, "reason": refused}
    if len(_waiting) >= WAITING_LIMIT:
        return {"allowed": False, "window": True, "reason": BUSY}
    try:
        asked = await anyio.to_thread.run_sync(lambda: confirming.question(command, args))
    except commands.CommandError as exc:
        return {"allowed": False, "window": True, "reason": str(exc)}
    if asked.get("done"):
        return {"allowed": True, "window": True, "reason": ""}
    refused = await _ask({"command": command, "what": asked["what"], "notes": [visible(line) for line in asked["lines"]], "offers": ["deny", "once"],
                          "owner": True, "title": asked["title"], "yes": asked["yes"]})
    return {"allowed": refused is None, "window": True, "reason": refused or ""}


@router.post("/agent/ask")
async def ask(request: Request) -> dict:
    command, args, body = await _agent_body(request)
    spec = REGISTRY.get(command)
    if spec is None or command in agent_keys.OWNER_ONLY:
        return {"allowed": False, "reason": "FormBench does not ask the person about that command for an outside agent."}
    refused = check_args(spec, args)
    if refused:
        return {"allowed": False, "reason": refused}
    if len(_waiting) >= WAITING_LIMIT:
        return {"allowed": False, "reason": BUSY}
    refused = await permit(command, f"{spec.label} ({command})", args, body.get("free_text") is True)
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
    if reply not in found["offers"]:
        raise HTTPException(400, f"answer is one of {', '.join(found['offers'])}")
    if reply == "always":
        _always.add(found["command"])
    found["answer"] = reply
    _waiting.pop(rid, None)
    found["event"].set()
    return {"ok": True, "id": rid, "answer": reply}
