import re
import uuid

from fastapi import APIRouter, HTTPException, Request

from app.core import agent_keys, config

router = APIRouter(prefix="/api/android", tags=["android"])
OUT_MAX = 64 * 1024 * 1024
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._ -]{0,119}")


@router.post("/outbox")
async def outbox(request: Request, name: str) -> dict:
    if not config.ANDROID or not agent_keys.window_valid(request.headers.get(agent_keys.WINDOW_HEADER)):
        raise HTTPException(404, "Not Found")
    if not NAME.fullmatch(name):
        raise HTTPException(422, "That file name cannot be used.")
    data = await request.body()
    if len(data) > OUT_MAX:
        raise HTTPException(413, "That file is too large to save from here.")
    folder = config.DATA_DIR / "exports" / uuid.uuid4().hex[:12]
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    path.write_bytes(data)
    return {"path": str(path), "name": name}
