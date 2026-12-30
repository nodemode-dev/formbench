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
from app.version import VERSION

AGENT_ROLE = agent_keys.AGENT_ROLE
OWNER_ONLY = agent_keys.OWNER_ONLY
OWNER_ONLY_REPLY = ("FormBench does not let outside agents mint or revoke access tokens, change passkeys or roles, send or review benchmarks, or delete anything. "
                    "Ask the person to do it in the FormBench window; do not retry.")
NO_ENGINE = ("The FormBench window is not running, so nobody can approve this change. Reading still works; ask the person to open "
             "FormBench, then retry.")
CUT_OFF = ("FormBench stopped answering while it ran this, so it is not known whether the change was made. Read the current state before you try again.")
RUN_SECONDS = 170.0
IN_ENGINE = frozenset({"stage.apps"})


async def _startup() -> None:
    config.ensure_dirs()
    db.create_all()
    for _order, hook in sorted(lifecycle.STARTUP, key=lambda item: item[0]):
        if hook in lifecycle.ENGINE_ONLY:
            continue
        result = hook()
        if inspect.isawaitable(result):
            await result


def _identity() -> tuple[commands.Identity, str, bool]:
    if config.LOCAL:
        return local.agent("stdio"), AGENT_ROLE, True
    return commands.Identity(via="mcp", client="stdio"), "visitor", False


def in_engine(cid: str, params: dict, free_text: bool = False) -> Any:
    found = agent_keys.running_engine()
    if found is None:
        raise commands.CommandError(NO_ENGINE, 403)
    base, key = found
    try:
        response = httpx.post(f"{base}/api/agent/run", json={"command": cid, "args": params, "free_text": free_text},
                              headers={agent_keys.AGENT_HEADER: key}, timeout=httpx.Timeout(RUN_SECONDS, connect=5.0), trust_env=False)
        answer = response.json()
    except (httpx.ConnectError, httpx.ConnectTimeout, ValueError):
        raise commands.CommandError(NO_ENGINE, 403) from None
    except httpx.HTTPError:
        raise commands.CommandError(CUT_OFF, 504) from None
    if response.status_code != 200 or not isinstance(answer, dict):
        raise commands.CommandError(NO_ENGINE, 403)
    if not answer.get("allowed"):
        raise commands.CommandError(str(answer.get("reason") or NO_ENGINE), 403)
    if answer.get("status") != 200:
        raise commands.CommandError(str(answer.get("error") or "FormBench could not run it"), int(answer.get("status") or 500))
    return answer.get("result")


def gate(cid: str, params: dict, ident: commands.Identity) -> bool:
    """Refuses what outside agents may not do. True: the call changes something, so the engine asks the person and runs it there."""
    if ident.role_cap is None:
        return False
    spec = commands.REGISTRY.get(cid)
    if spec is None:
        return False
    if (ident.scopes is not None and spec.scope not in ident.scopes) or RANK.get(spec.role, len(RANK)) > RANK[ident.role_cap]:
        raise commands.CommandError(f"{cid} is not open to outside agents: it needs the {spec.role} role and the {spec.scope} scope. "
                                    "Ask the person to do it in the FormBench window; do not retry.", 403)
    if not spec.mutates:
        return False
    if cid in OWNER_ONLY:
        raise commands.CommandError(OWNER_ONLY_REPLY, 403)
    commands.check_params(spec, params)
    return True


def run(cid: str, params: dict, ident: commands.Identity, free_text: bool = False) -> Any:
    if gate(cid, params, ident):
        return in_engine(cid, params, free_text)
    if cid in IN_ENGINE and ident.role_cap is not None:
        try:
            return in_engine(cid, params)
        except commands.CommandError:
            pass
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


def summary() -> dict:
    discovery.load_commands()
    view = mcp_server.View(commands=commands.catalogue())
    if config.LOCAL:
        view = mcp_server.View(commands=view.commands, role=AGENT_ROLE, scopes=agent_keys.AGENT_SCOPES, signed_in=True, hidden=OWNER_ONLY)
    return {"app": "formbench", "version": VERSION, "tools": len(mcp_server.to_tools(view)), "transports": ["stdio"]}


def main(options: list[str]) -> None:
    logging.basicConfig(level=logging.WARNING, stream=sys.stderr, format="%(levelname)s %(name)s %(message)s")
    if "--check" in options:
        print(json.dumps(summary()), flush=True)
        return
    asyncio.run(serve())


if __name__ == "__main__":
    main(sys.argv[1:])
