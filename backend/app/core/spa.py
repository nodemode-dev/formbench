import html
import mimetypes
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path

from fastapi import Request
from fastapi.responses import FileResponse, HTMLResponse, Response

from app.auth import local
from app.core import config

MetaProvider = Callable[[str], dict[str, str] | None]
PROVIDERS: list[MetaProvider] = []
MARKER = "<!--fr:meta-->"
RESERVED = ("api/", "mcp", "embed/v1/frame")


def register_meta(fn: MetaProvider) -> MetaProvider:
    PROVIDERS.append(fn)
    return fn


def _tags(meta: dict[str, str]) -> str:
    title = html.escape(meta.get("title", config.APP_NAME))
    desc = html.escape(meta.get("description", ""))
    url = html.escape(meta.get("url", config.PUBLIC_URL))
    parts = [f'<meta property="og:title" content="{title}">', f'<meta property="og:description" content="{desc}">',
             f'<meta property="og:url" content="{url}">', '<meta property="og:site_name" content="FormRanker">',
             f'<meta name="description" content="{desc}">', '<meta name="twitter:card" content="summary_large_image">']
    if config.LOCAL:
        parts.append(f'<meta name="fr-owner" content="{local.ROLE}">')
    if meta.get("image"):
        parts.append(f'<meta property="og:image" content="{html.escape(meta["image"])}">')
    return "".join(parts)


@lru_cache(maxsize=1)
def _index(path: str, mtime: float) -> str:
    return Path(path).read_text(encoding="utf-8")


def _meta_for(route: str) -> dict[str, str]:
    for provider in PROVIDERS:
        try:
            found = provider(route)
        except Exception:
            found = None
        if found:
            return found
    return {"title": "FormRanker", "description": "How close each Form product is to the software it aims to replace, tested and ranked by the people who use them.",
            "url": config.PUBLIC_URL + route}


def serve(request: Request, path: str) -> Response:
    dist = config.static_dir()
    if dist is None:
        return HTMLResponse("<!doctype html><title>FormRanker</title><p>The frontend is not built. Run ./formranker build, or open the dev server on port "
                            f"{config.FRONTEND_PORT}.</p>", status_code=503)
    if path and not path.startswith(RESERVED):
        candidate = (dist / path).resolve()
        if candidate.is_file() and dist.resolve() in candidate.parents:
            media = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
            headers = {"cache-control": "public, max-age=31536000, immutable"} if path.startswith("assets/") else {}
            return FileResponse(candidate, media_type=media, headers=headers)
    if path.startswith("api/"):
        return Response(status_code=404)
    index = dist / "index.html"
    page = _index(str(index), index.stat().st_mtime)
    route = "/" + path
    if request.url.query:
        route += "?" + request.url.query
    response = HTMLResponse(page.replace(MARKER, _tags(_meta_for(route))), headers={"cache-control": "no-cache"})
    local.sign_in(request, response)
    return response
