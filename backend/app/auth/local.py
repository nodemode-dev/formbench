import getpass

from fastapi import Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session as DB

from app.core import config, lifecycle
from app.core.db import new_session
from app.engine import identity
from app.models.account import Account

ROLE = "admin"


def _display_name() -> str:
    try:
        return " ".join(getpass.getuser().split())[:80]
    except Exception:
        return ""


def owner(db: DB) -> Account:
    account = db.scalars(select(Account).where(Account.handle == config.OWNER_HANDLE)).one_or_none()
    if account is None:
        account = Account(handle=config.OWNER_HANDLE, display_name=_display_name() or "Owner", role=ROLE)
        db.add(account)
        db.flush()
    elif account.role != ROLE:
        account.role = ROLE
    return account


def owner_id() -> int:
    db = new_session()
    try:
        found = owner(db).id
        db.commit()
        return found
    finally:
        db.close()


@lifecycle.on_startup(order=20)
def ensure_owner() -> None:
    if config.LOCAL:
        owner_id()


def sign_in(request: Request, response: Response) -> None:
    if not config.LOCAL:
        return
    db = new_session()
    try:
        cookie = request.cookies.get(config.SESSION_COOKIE)
        if cookie and identity.from_cookie(db, cookie) is not None:
            db.commit()
            return
        identity.start_session(db, owner(db), response, request, "local")
        db.commit()
    finally:
        db.close()
