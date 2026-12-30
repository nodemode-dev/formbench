import logging
from typing import Any

import anyio
from fastapi import APIRouter, Body, Request
from fastapi.responses import JSONResponse

from app.core import agent_keys, config
from app.engine import identity
from app.engine.commands import REGISTRY, CommandError, Identity, catalogue, dispatch

router = APIRouter(prefix="/api", tags=["commands"])
log = logging.getLogger("formbench.commands")


def _cross_site(request: Request, ident: Identity) -> bool:
    if ident.scopes is not None or request.cookies.get(config.SESSION_COOKIE) is None:
        return False
    if not request.headers.get(identity.CLIENT_HEADER):
        return True
    origin = request.headers.get("origin")
    if origin is None:
        return False
    if origin.split("://", 1)[-1].rstrip("/") == request.headers.get("host", ""):
        return False
    allowed = {config.PUBLIC_URL, f"http://127.0.0.1:{config.FRONTEND_PORT}", f"http://localhost:{config.FRONTEND_PORT}",
               f"http://127.0.0.1:{config.PORT}", f"http://localhost:{config.PORT}"}
    return origin.rstrip("/") not in allowed


async def run_command(cid: str, params: dict | None, ident: Identity) -> tuple[int, dict]:
    try:
        result = await anyio.to_thread.run_sync(lambda: dispatch(cid, params or {}, ident))
    except CommandError as exc:
        return exc.status, {"ok": False, "command": cid, "error": str(exc)}
    except Exception as exc:
        log.exception("command %s failed", cid)
        return 500, {"ok": False, "command": cid, "error": f"{type(exc).__name__}: {exc}"}
    return 200, {"ok": True, "command": cid, "result": result}


@router.get("/commands")
def list_commands(group: str | None = None) -> dict:
    items = catalogue()
    if group:
        items = [c for c in items if c["group"] == group]
    return {"commands": items, "count": len(items)}


@router.get("/commands/{cid}")
def describe(cid: str) -> Any:
    spec = REGISTRY.get(cid)
    if spec is None:
        return JSONResponse({"ok": False, "error": f"Unknown command: {cid}"}, status_code=404)
    return next(c for c in catalogue() if c["id"] == cid)


@router.post("/commands/{cid}")
async def run(cid: str, request: Request, params: dict | None = Body(default=None)) -> Any:
    ident = await anyio.to_thread.run_sync(lambda: identity.resolve(request, "window"))
    if _cross_site(request, ident):
        return JSONResponse({"ok": False, "command": cid, "error": "cross-site request refused"}, status_code=403)
    ident.confirmed = ident.via == "window" and config.LOCAL and agent_keys.window_valid(request.headers.get(agent_keys.WINDOW_HEADER))
    status, body = await run_command(cid, params, ident)
    return body if status == 200 else JSONResponse(body, status_code=status)
