from datetime import timedelta

from fastapi import Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session as DB

from app.core import config, security
from app.core.db import new_session, now
from app.engine.commands import Identity
from app.models.account import ApiToken, Account, Session

CLIENT_HEADER = "x-formranker-client"


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded and request.client and request.client.host in ("127.0.0.1", "::1"):
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else ""


def _bearer(request: Request) -> str | None:
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return None


def from_token(db: DB, token: str) -> tuple[int, frozenset[str]] | None:
    row = db.scalars(select(ApiToken).where(ApiToken.token_hash == security.hash_token(token))).one_or_none()
    if row is None or row.revoked_at is not None or (row.expires_at is not None and row.expires_at < now()):
        return None
    row.last_used_at = now()
    return row.account_id, frozenset(row.scopes or [])


def from_cookie(db: DB, value: str) -> int | None:
    row = db.scalars(select(Session).where(Session.token_hash == security.hash_token(value))).one_or_none()
    if row is None or row.expires_at < now():
        return None
    stamp = now()
    if (stamp - row.last_seen_at) > timedelta(minutes=5):
        row.last_seen_at = stamp
        account = db.get(Account, row.account_id)
        if account is not None:
            account.last_seen_at = stamp
    return row.account_id


def resolve(request: Request, via: str = "window") -> Identity:
    ident = Identity(via=via, ip=client_ip(request), client=request.headers.get(CLIENT_HEADER, "") or request.headers.get("user-agent", "")[:120])
    token = _bearer(request)
    cookie = request.cookies.get(config.SESSION_COOKIE)
    if token is None and cookie is None:
        return ident
    db = new_session()
    try:
        if token is not None:
            found = from_token(db, token)
            if found is not None:
                ident.account_id, ident.scopes = found
                ident.via = "api" if via == "window" else via
        elif cookie is not None:
            ident.account_id = from_cookie(db, cookie)
        db.commit()
    finally:
        db.close()
    return ident


def start_session(db: DB, account: Account, response: Response, request: Request, method: str) -> Session:
    raw = security.random_token(32)
    row = Session(account_id=account.id, token_hash=security.hash_token(raw), expires_at=now() + timedelta(days=config.SESSION_DAYS),
                  user_agent=request.headers.get("user-agent", "")[:300], ip=client_ip(request), method=method)
    db.add(row)
    account.last_seen_at = now()
    response.set_cookie(config.SESSION_COOKIE, raw, max_age=config.SESSION_DAYS * 86400, httponly=True, secure=config.COOKIE_SECURE,
                        samesite="lax", domain=config.COOKIE_DOMAIN, path="/")
    return row


def end_session(db: DB, request: Request, response: Response) -> None:
    raw = request.cookies.get(config.SESSION_COOKIE)
    if raw:
        row = db.scalars(select(Session).where(Session.token_hash == security.hash_token(raw))).one_or_none()
        if row is not None:
            db.delete(row)
    response.delete_cookie(config.SESSION_COOKIE, domain=config.COOKIE_DOMAIN, path="/")
