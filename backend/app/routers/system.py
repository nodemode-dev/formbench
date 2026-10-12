from fastapi import APIRouter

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
