import getpass

from fastapi import Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session as DB

from app.core import agent_keys, config, lifecycle
from app.core.db import new_session
from app.engine import identity, settings
from app.engine.commands import Identity
from app.models.account import Account
from app.submissions import signing

ROLE = "tester"
REVIEWER_ROLE = "admin"
RAISED = ("maintainer", "admin")


def proof(login: str, key: str) -> str:
    return f"{login} {signing.fingerprint(key)}"


def proved(db: DB) -> bool:
    login, key, kept = (str(settings.get(db, name) or "").strip() for name in ("review_login", "review_key", "review_proof"))
    if not (login and key and kept):
        return False
    try:
        return proof(login, key) == kept
    except signing.SignError:
        return False


def settle(db: DB) -> Account:
    account = owner(db)
    if proved(db):
        account.role = REVIEWER_ROLE
    elif account.role in RAISED:
        account.role = ROLE
    return account


def role() -> str:
    db = new_session()
    try:
        found = owner(db).role
        db.commit()
        return found
    finally:
        db.close()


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
    return account


def owner_id() -> int:
    db = new_session()
    try:
        found = owner(db).id
        db.commit()
        return found
    finally:
        db.close()


def agent(client: str, confirmed: bool = False) -> Identity:
    return Identity(account_id=owner_id(), scopes=agent_keys.AGENT_SCOPES, via="mcp", client=client, role_cap=agent_keys.AGENT_ROLE, confirmed=confirmed)


@lifecycle.on_startup(order=20)
def ensure_owner() -> None:
    if not config.LOCAL:
        return
    db = new_session()
    try:
        settle(db)
        db.commit()
    finally:
        db.close()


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
