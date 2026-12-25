import asyncio
import inspect
import json
import logging
import sys
from typing import Any

import anyio
import httpx
from mcp.server.stdio import stdio_server

from app import mcp_server
from app.auth import local
from app.core import agent_keys, config, db, lifecycle
from app.engine import commands, discovery
from app.models.account import RANK

AGENT_SCOPES = frozenset({"read", "test", "report"})
AGENT_ROLE = "tester"
OWNER_ONLY = agent_keys.OWNER_ONLY
OWNER_ONLY_REPLY = ("FormBench does not let outside agents mint or revoke access tokens, change passkeys or roles, send or review benchmarks, or delete anything. "
                    "Ask the person to do it in the FormBench window; do not retry.")
NO_ENGINE = ("The FormBench window is not running, so nobody can approve this change. Reading still works; ask the person to open "
             "FormBench, then retry.")
ASK_SECONDS = 95.0


async def _startup() -> None:
    config.ensure_dirs()
    db.create_all()
    for _order, hook in sorted(lifecycle.STARTUP, key=lambda item: item[0]):
        result = hook()
        if inspect.isawaitable(result):
            await result


def _identity() -> tuple[commands.Identity, str, bool]:
    if config.LOCAL:
        ident = commands.Identity(account_id=local.owner_id(), scopes=AGENT_SCOPES, via="mcp", client="stdio", role_cap=AGENT_ROLE)
        return ident, AGENT_ROLE, True
    return commands.Identity(via="mcp", client="stdio"), "visitor", False


def _engine() -> tuple[str, str]:
    try:
        found = json.loads(agent_keys.engine_file().read_text(encoding="utf-8"))
        key = agent_keys.key_file().read_text(encoding="utf-8").strip()
        port = int(found["port"])
    except (OSError, ValueError, KeyError, TypeError):
        raise commands.CommandError(NO_ENGINE, 403) from None
    return f"http://127.0.0.1:{port}{found.get('base') or ''}", key


def ask_window(cid: str, label: str, params: dict, free_text: bool = False) -> None:
    base, key = _engine()
    try:
        response = httpx.post(f"{base}/api/agent/ask", json={"command": cid, "label": label, "args": params, "free_text": free_text},
                              headers={agent_keys.AGENT_HEADER: key},
                              timeout=ASK_SECONDS, trust_env=False)
        answer = response.json()
    except (httpx.HTTPError, ValueError):
        raise commands.CommandError(NO_ENGINE, 403) from None
    if response.status_code != 200 or not isinstance(answer, dict):
        raise commands.CommandError(NO_ENGINE, 403)
    if not answer.get("allowed"):
        raise commands.CommandError(str(answer.get("reason") or NO_ENGINE), 403)


def gate(cid: str, params: dict, ident: commands.Identity, free_text: bool = False) -> None:
    if ident.role_cap is None:
        return
    spec = commands.REGISTRY.get(cid)
    if spec is None:
        return
    if (ident.scopes is not None and spec.scope not in ident.scopes) or RANK.get(spec.role, len(RANK)) > RANK[ident.role_cap]:
        raise commands.CommandError(f"{cid} is not open to outside agents: it needs the {spec.role} role and the {spec.scope} scope. "
                                    "Ask the person to do it in the FormBench window; do not retry.", 403)
    if not spec.mutates:
        return
    if cid in OWNER_ONLY:
        raise commands.CommandError(OWNER_ONLY_REPLY, 403)
    ask_window(cid, f"{spec.label} ({cid})", commands.check_params(spec, params), free_text)


def run(cid: str, params: dict, ident: commands.Identity, free_text: bool = False) -> Any:
    gate(cid, params, ident, free_text)
    return commands.dispatch(cid, params, ident)


async def serve() -> None:
    discovery.load_commands()
    await _startup()
    ident, role, signed_in = _identity()
    view = mcp_server.View(commands=commands.catalogue(), role=role, scopes=ident.scopes, signed_in=signed_in,
                           hidden=OWNER_ONLY if ident.role_cap is not None else frozenset())

    async def call(ctx: Any, cid: str, params: dict) -> Any:
        free_text = mcp_server.FREE_TEXT.get()
        return await anyio.to_thread.run_sync(lambda: run(cid, params, ident, free_text))

    async def catalogue(ctx: Any) -> mcp_server.View:
        return view

    server = mcp_server.build(call, catalogue)
    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


def main() -> None:
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr, format="%(levelname)s %(name)s %(message)s")
    asyncio.run(serve())


if __name__ == "__main__":
    main()
