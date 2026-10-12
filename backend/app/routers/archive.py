from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse

from app.parity import tracker

router = APIRouter(prefix="/api/archive", tags=["archive"])

CSP = "sandbox allow-scripts allow-popups"


@router.get("/v3.1/{product}", response_class=HTMLResponse)
def archive_page(product: str) -> HTMLResponse:
    try:
        html = tracker.load().page(product)
    except FileNotFoundError:
        html = None
    if html is None:
        raise HTTPException(404, f"No archived v3.1 page for {product}")
    return HTMLResponse(html, headers={"Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=3600"})
