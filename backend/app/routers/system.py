from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse

from app.core import config
from app.core.db import new_session
from app.engine import discovery, settings
from app.engine.commands import REGISTRY

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health() -> dict:
    return {"ok": True, "name": config.APP_NAME, "version": config.describe()["version"], "commands": len(REGISTRY)}


@router.get("/config")
def public_config() -> dict:
    db = new_session()
    try:
        public = settings.snapshot(db, public_only=True)
    finally:
        db.close()
    out = config.describe()
    out["settings"] = public
    if not config.PRODUCTION:
        out["skipped_modules"] = discovery.FAILED
    return out


NOTICES_CAP = 16 * 1024 * 1024


@router.get("/notices", response_class=PlainTextResponse)
def notices() -> PlainTextResponse:
    try:
        with open(config.notices_path(), "r", encoding="utf-8") as handle:
            text = handle.read(NOTICES_CAP + 1)
    except OSError:
        raise HTTPException(404, detail="The third-party notices are not in this build")
    if len(text) > NOTICES_CAP:
        raise HTTPException(500, detail="The third-party notices file is larger than expected")
    return PlainTextResponse(text, headers={"Cache-Control": "no-store"})
