from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse

from app.core import config
from app.engine import identity
from app.parity import tracker

router = APIRouter(prefix="/api/archive", tags=["archive"])

CSP = "sandbox allow-scripts allow-popups"


@router.get("/v3.1/{product}", response_class=HTMLResponse)
def archive_page(product: str, request: Request) -> HTMLResponse:
    if not config.OPEN_READ and identity.resolve(request, "window").account_id is None:
        raise HTTPException(401, "Sign in to see FormRanker")
    try:
        html = tracker.load().page(product)
    except FileNotFoundError:
        html = None
    if html is None:
        raise HTTPException(404, f"No archived v3.1 page for {product}")
    return HTMLResponse(html, headers={"Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600"})
