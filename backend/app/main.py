import asyncio
import inspect
import logging
import mimetypes
from contextlib import AsyncExitStack, asynccontextmanager
from urllib.parse import quote

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.auth import local
from app.core import config, db, events, lifecycle, spa
from app.core.local_guard import LocalGuard
from app.engine import discovery

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("formbench")

discovery.load_commands()
ROUTER_MODULES = discovery.load_routers()


async def _call(fn) -> None:
    result = fn()
    if inspect.isawaitable(result):
        await result


@asynccontextmanager
async def lifespan(_: FastAPI):
    events.bind(asyncio.get_running_loop())
    config.ensure_dirs()
    db.create_all()
    for _order, hook in sorted(lifecycle.STARTUP, key=lambda item: item[0]):
        await _call(hook)
    async with AsyncExitStack() as stack:
        for ctx in lifecycle.CONTEXTS:
            await stack.enter_async_context(ctx())
        yield
    for hook in lifecycle.SHUTDOWN:
        await _call(hook)


class PublicCors(BaseHTTPMiddleware):
    PREFIXES = ("/api/public/", "/embed/")

    async def dispatch(self, request: Request, call_next):
        origin = request.headers.get("origin")
        scoped = request.url.path.startswith(self.PREFIXES)
        allowed = scoped and origin is not None and (origin in config.PUBLIC_CORS or "*" in config.PUBLIC_CORS)
        if scoped and request.method == "OPTIONS":
            response = Response(status_code=204)
        else:
            response = await call_next(request)
        if allowed:
            response.headers["access-control-allow-origin"] = origin
            response.headers["access-control-allow-methods"] = "GET, OPTIONS"
            response.headers["access-control-allow-headers"] = "content-type"
            response.headers["vary"] = "origin"
        return response


class StripBase:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        base = config.BASE_PATH
        old = config.OLD_BASE_PATH
        path = scope.get("path", "") if scope["type"] == "http" else ""
        if base and base != old and path.startswith(old + "/api/hooks/"):
            rest = path[len(old):]
            await self.inner(dict(scope, path=rest, raw_path=rest.encode("utf-8")), receive, send)
            return
        if base and base != old and (path == old or path.startswith(old + "/")):
            raw = scope.get("raw_path") or quote(path).encode("ascii")
            tail = quote(raw.decode("latin-1")[len(old):], safe="/%:@!$&'()*+,;=-._~")
            query = quote(scope.get("query_string", b"").decode("latin-1"), safe="/%:@!$&'()*+,;=-._~?")
            target = base + tail + (f"?{query}" if query else "")
            await Response(status_code=308, headers={"location": target})(scope, receive, send)
            return
        if base and scope["type"] in ("http", "websocket"):
            path = scope.get("path", "")
            if path == base or path.startswith(base + "/"):
                rest = path[len(base):] or "/"
                scope = dict(scope, path=rest, raw_path=rest.encode("utf-8"))
        await self.inner(scope, receive, send)


app = FastAPI(title=config.APP_NAME, version=config.describe()["version"], lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json")
app.add_middleware(PublicCors)
app.add_middleware(StripBase)
app.add_middleware(LocalGuard, origins=config.window_origins(), skip=lambda scope: not config.LOCAL)
for module in ROUTER_MODULES:
    app.include_router(module.router)
for extra in lifecycle.ROUTES:
    app.router.routes.append(extra)


@app.exception_handler(Exception)
async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
    log.exception("unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
    return JSONResponse({"ok": False, "error": f"{type(exc).__name__}: {exc}"}, status_code=500)


@app.get("/{path:path}", include_in_schema=False)
def frontend(request: Request, path: str) -> Response:
    return spa.serve(request, path)
