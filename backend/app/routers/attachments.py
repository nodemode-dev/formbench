from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import select

from app.core import config, ratelimit
from app.core.db import new_session
from app.engine import identity
from app.engine.dto import attachment as attachment_dto
from app.models.account import Account
from app.models.core import Attachment
from app.models.report import Report
from app.reports import uploads

router = APIRouter(prefix="/api/attachments", tags=["attachments"])
CHUNK = 1024 * 1024


def _fail(message: str, status: int) -> JSONResponse:
    return JSONResponse({"ok": False, "error": message}, status_code=status)


@router.post("")
async def upload(request: Request, file: UploadFile = File(...)):
    ident = identity.resolve(request)
    limit = config.MAX_UPLOAD_MB * 1024 * 1024
    if ident.account_id is None:
        return _fail("sign in to attach files", 401)
    if ident.scopes is not None and "report" not in ident.scopes:
        return _fail("this token lacks the report scope", 403)
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit + 64 * 1024:
        return _fail(f"files can be at most {config.MAX_UPLOAD_MB} MB", 413)
    data = bytearray()
    while True:
        chunk = await file.read(CHUNK)
        if not chunk:
            break
        data.extend(chunk)
        if len(data) > limit:
            return _fail(f"files can be at most {config.MAX_UPLOAD_MB} MB", 413)
    db = new_session()
    try:
        account = db.get(Account, ident.account_id)
        if account is None or account.role in ("banned", "visitor"):
            return _fail("this account cannot attach files", 403)
        if not ratelimit.allow(f"attachments.upload:a{account.id}", "60/hour"):
            return _fail("too many uploads, try again shortly", 429)
        try:
            found = uploads.sniff(bytes(data), file.filename or "")
            sha = uploads.digest(bytes(data))
            rel = uploads.relative_path(sha, found.ext)
            uploads.store(bytes(data), rel)
        except uploads.Rejected as exc:
            return _fail(str(exc), 415)
        item = Attachment(account_id=account.id, name=uploads.safe_name(file.filename or "", found.ext), mime=found.mime, size=len(data),
                          sha256=sha, path=rel, width=found.width, height=found.height)
        db.add(item)
        db.commit()
        return attachment_dto(item)
    finally:
        db.close()


@router.get("/{attachment_id}/{name}")
def download(attachment_id: int, name: str):
    db = new_session()
    try:
        item = db.get(Attachment, attachment_id)
        if item is None or item.name != name:
            return _fail("that file was not found", 404)
        if item.target and item.target.startswith("report:") and item.target[7:].isdigit():
            owner = db.get(Report, int(item.target[7:]))
            if owner is not None and owner.hidden:
                return _fail("that file was not found", 404)
        path = uploads.locate(item.path)
        if path is None:
            return _fail("that file was not found", 404)
        mime, filename = item.mime, item.name
    finally:
        db.close()
    return FileResponse(path, media_type=mime, filename=filename, content_disposition_type=uploads.disposition(mime),
                        headers={"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
                                 "Cache-Control": "public, max-age=31536000, immutable"})
