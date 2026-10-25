import asyncio
import inspect
import logging
import sys
from typing import Any

import anyio
from mcp.server.stdio import stdio_server

from app import mcp_server
from app.auth import local
from app.core import config, db, lifecycle
from app.engine import commands, discovery


async def _startup() -> None:
    config.ensure_dirs()
    db.create_all()
    for _order, hook in sorted(lifecycle.STARTUP, key=lambda item: item[0]):
        result = hook()
        if inspect.isawaitable(result):
            await result


def _identity() -> tuple[commands.Identity, str, bool]:
    if config.LOCAL:
        return commands.Identity(account_id=local.owner_id(), via="mcp", client="stdio"), local.ROLE, True
    return commands.Identity(via="mcp", client="stdio"), "visitor", False


async def serve() -> None:
    discovery.load_commands()
    await _startup()
    ident, role, signed_in = _identity()
    view = mcp_server.View(commands=commands.catalogue(), role=role, signed_in=signed_in)

    async def call(ctx: Any, cid: str, params: dict) -> Any:
        return await anyio.to_thread.run_sync(lambda: commands.dispatch(cid, params, ident))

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
