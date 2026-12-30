import logging
from typing import Any
from urllib.parse import quote, urlsplit

from fastapi import APIRouter, Body, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DB

from app.auth import dtos, github, handles, passwords, roles
from app.core import config, ratelimit, security
from app.core.db import new_session
from app.engine import identity
from app.engine.identity import CLIENT_HEADER
from app.models.account import Account, Passkey, Session

if config.ANDROID:
    from app.auth import no_passkeys as passkeys
else:
    from app.auth import passkeys

router = APIRouter(prefix="/api/auth", tags=["auth"])
log = logging.getLogger("formbench.auth")

STATE_COOKIE = "fr_oauth"
STATE_PATH = "/api/auth/github"
STATE_TTL = 600


def _fail(message: str, status: int) -> JSONResponse:
    return JSONResponse({"ok": False, "error": message}, status_code=status)


def safe_next(value: Any) -> str:
    if not isinstance(value, str):
        return "/"
    text = value.strip()
    if not text.startswith("/") or text.startswith("//") or len(text) > 600 or any(ch == "\\" or ord(ch) < 32 or ord(ch) == 127 for ch in text):
        return "/"
    parts = urlsplit(text)
    if parts.scheme or parts.netloc or parts.path.startswith("/api/") or parts.path.rstrip("/") == "/signin":
        return "/"
    return text


def _signin_url(code: str, target: str) -> str:
    url = f"/signin?error={code}"
    return url if target == "/" else f"{url}&next={quote(target, safe='/')}"


def _refused(request: Request) -> JSONResponse | None:
    if not request.headers.get(CLIENT_HEADER):
        return _fail("This request must come from the FormBench window.", 403)
    origin = request.headers.get("origin")
    if origin is None or origin.split("://", 1)[-1].rstrip("/") == request.headers.get("host", ""):
        return None
    allowed = {config.PUBLIC_URL, *config.WEBAUTHN_ORIGINS, f"http://127.0.0.1:{config.FRONTEND_PORT}", f"http://localhost:{config.FRONTEND_PORT}",
               f"http://127.0.0.1:{config.PORT}", f"http://localhost:{config.PORT}"}
    return None if origin.rstrip("/") in allowed else _fail("Cross-site request refused.", 403)


def _throttled(request: Request, name: str, rule: str) -> JSONResponse | None:
    if ratelimit.allow(f"auth.{name}:{identity.client_ip(request)}", rule):
        return None
    return _fail("Too many attempts. Wait a minute and try again.", 429)


def _guard(request: Request, name: str, rule: str) -> JSONResponse | None:
    return _refused(request) or _throttled(request, name, rule)


def _window_account(db: DB, request: Request) -> Account | None:
    ident = identity.resolve(request)
    if ident.account_id is None or ident.scopes is not None:
        return None
    return db.get(Account, ident.account_id)


def _sign_in(db: DB, request: Request, response: Response, account: Account, method: str) -> None:
    raw = request.cookies.get(config.SESSION_COOKIE)
    if raw:
        db.execute(delete(Session).where(Session.token_hash == security.hash_token(raw)))
    identity.start_session(db, account, response, request, method=method)


def _body(payload: Any) -> dict:
    return payload if isinstance(payload, dict) else {}


@router.get("/github/start")
def github_start(request: Request, next_path: str | None = Query(default=None, alias="next")) -> Response:
    target = safe_next(next_path)
    if not github.configured():
        return RedirectResponse(_signin_url("github", target), status_code=303)
    if not ratelimit.allow(f"auth.github:{identity.client_ip(request)}", "30/min"):
        return RedirectResponse(_signin_url("busy", target), status_code=303)
    state = security.sign({"n": security.random_token(16), "next": target}, STATE_TTL)
    response = RedirectResponse(github.authorize_url(state), status_code=303)
    response.set_cookie(STATE_COOKIE, state, max_age=STATE_TTL, httponly=True, secure=config.COOKIE_SECURE, samesite="lax", path=STATE_PATH)
    return response


@router.get("/github/callback")
def github_callback(request: Request, code: str | None = None, state: str | None = None, error: str | None = None) -> Response:
    cookie = request.cookies.get(STATE_COOKIE) or ""
    payload = security.unsign(cookie) if cookie else None
    target = safe_next(payload.get("next")) if payload else "/"

    def back(path: str) -> Response:
        response = RedirectResponse(path, status_code=303)
        response.delete_cookie(STATE_COOKIE, path=STATE_PATH, secure=config.COOKIE_SECURE, httponly=True, samesite="lax")
        return response

    if not github.configured():
        return back(_signin_url("github", target))
    if payload is None or not state or not security.constant_equal(state, cookie):
        return back(_signin_url("state", target))
    if error:
        return back(_signin_url("denied", target))
    if not code or len(code) > 200:
        return back(_signin_url("exchange", target))
    try:
        token = github.exchange(code)
    except github.GitHubError as exc:
        log.warning("GitHub code exchange failed: %s", exc)
        return back(_signin_url("exchange", target))
    try:
        profile = github.fetch_profile(token)
    except github.GitHubError as exc:
        log.warning("GitHub profile read failed: %s", exc)
        return back(_signin_url("profile", target))
    db = new_session()
    try:
        account = github.upsert(db, profile)
        response = back(target)
        _sign_in(db, request, response, account, "github")
        db.commit()
    except Exception:
        db.rollback()
        log.exception("GitHub sign-in for %s could not be saved", profile.login)
        return back(_signin_url("server", target))
    finally:
        db.close()
    return response


@router.post("/passkey/register/options")
def register_options(request: Request) -> Response:
    if (refused := _guard(request, "register", "20/min")) is not None:
        return refused
    db = new_session()
    try:
        account = _window_account(db, request)
        if account is None:
            return _fail("Sign in to add a passkey.", 401)
        existing = list(db.scalars(select(Passkey).where(Passkey.account_id == account.id)))
        if len(existing) >= passkeys.PER_ACCOUNT:
            return _fail(f"An account can hold {passkeys.PER_ACCOUNT} passkeys. Remove one you no longer use first.", 409)
        options = passkeys.registration_options(db, "register", account.handle, account.display_name or account.handle, account.id, existing)
        db.commit()
        return JSONResponse(options)
    finally:
        db.close()


@router.post("/passkey/register/verify")
def register_verify(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "register", "20/min")) is not None:
        return refused
    body = _body(payload)
    db = new_session()
    try:
        account = _window_account(db, request)
        if account is None:
            return _fail("Sign in to add a passkey.", 401)
        credential = body.get("credential")
        challenge = passkeys.take(db, credential, "register", account.id)
        verified = passkeys.verify_new(credential, challenge)
        item = passkeys.save(db, account.id, verified, credential, passkeys.clean_name(body.get("name"), request.headers.get("user-agent", "")))
        db.commit()
        return JSONResponse(dtos.passkey(item))
    except passkeys.PasskeyError as exc:
        db.rollback()
        return _fail(str(exc), exc.status)
    finally:
        db.close()


@router.post("/passkey/login/options")
def login_options(request: Request) -> Response:
    if (refused := _guard(request, "login", "30/min")) is not None:
        return refused
    db = new_session()
    try:
        options = passkeys.authentication_options(db)
        db.commit()
        return JSONResponse(options)
    finally:
        db.close()


@router.post("/passkey/login/verify")
def login_verify(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "login", "30/min")) is not None:
        return refused
    db = new_session()
    try:
        credential = _body(payload).get("credential")
        challenge = passkeys.take(db, credential, "login")
        item = passkeys.verify_login(db, credential, challenge)
        account = db.get(Account, item.account_id)
        if account is None:
            raise passkeys.PasskeyError("This passkey's account no longer exists.", 401)
        response = JSONResponse(dtos.me(db, account))
        _sign_in(db, request, response, account, "passkey")
        db.commit()
        return response
    except passkeys.PasskeyError as exc:
        db.rollback()
        return _fail(str(exc), exc.status)
    finally:
        db.close()


@router.post("/passkey/signup/options")
def signup_options(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "signup", "10/min")) is not None:
        return refused
    body = _body(payload)
    handle = handles.normalize(body.get("handle"))
    if (problem := handles.problem(handle)) is not None:
        return _fail(problem, 422)
    if handle in handles.RESERVED:
        return _fail(f"@{handle} is reserved. Choose another handle.", 409)
    raw_name = body.get("display_name")
    display_name = " ".join(raw_name.split()) if isinstance(raw_name, str) else ""
    if len(display_name) > 80:
        return _fail("A display name is at most 80 characters.", 422)
    db = new_session()
    try:
        if handles.taken(db, handle):
            return _fail(f"@{handle} is taken. Choose another handle.", 409)
        options = passkeys.registration_options(db, "signup", handle, display_name or handle, data={"handle": handle, "display_name": display_name})
        db.commit()
        return JSONResponse(options)
    finally:
        db.close()


@router.post("/passkey/signup/verify")
def signup_verify(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "signup", "10/min")) is not None:
        return refused
    body = _body(payload)
    db = new_session()
    try:
        credential = body.get("credential")
        challenge = passkeys.take(db, credential, "signup")
        handle = handles.normalize((challenge.data or {}).get("handle"))
        display_name = str((challenge.data or {}).get("display_name") or "")[:80]
        if handles.problem(handle) or handle in handles.RESERVED:
            raise passkeys.PasskeyError("That sign-up request was not valid. Start again.", 422)
        verified = passkeys.verify_new(credential, challenge)
        if handles.taken(db, handle):
            raise passkeys.PasskeyError(f"@{handle} was taken a moment ago. Choose another handle.", 409)
        account = Account(handle=handle, display_name=display_name, role="tester")
        db.add(account)
        db.flush()
        passkeys.save(db, account.id, verified, credential, passkeys.clean_name(body.get("name"), request.headers.get("user-agent", "")))
        response = JSONResponse(dtos.me(db, account))
        _sign_in(db, request, response, account, "passkey")
        db.commit()
        return response
    except passkeys.PasskeyError as exc:
        db.rollback()
        return _fail(str(exc), exc.status)
    except IntegrityError:
        db.rollback()
        return _fail("That handle or passkey was registered a moment ago. Start again.", 409)
    finally:
        db.close()


@router.post("/password/signup")
def password_signup(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "signup", "10/min")) is not None:
        return refused
    body = _body(payload)
    handle = handles.normalize(body.get("handle"))
    if (problem := handles.problem(handle)) is not None:
        return _fail(problem, 422)
    if handle in handles.RESERVED:
        return _fail(f"@{handle} is reserved. Choose another handle.", 409)
    password = body.get("password")
    if (problem := passwords.problem(password)) is not None:
        return _fail(problem, 422)
    email = str(body.get("email") or "").strip().lower()
    if (problem := passwords.email_problem(email)) is not None:
        return _fail(problem, 422)
    raw_name = body.get("display_name")
    display_name = " ".join(raw_name.split())[:80] if isinstance(raw_name, str) else ""
    db = new_session()
    try:
        if handles.taken(db, handle):
            return _fail(f"@{handle} is taken. Choose another handle.", 409)
        if email and db.scalars(select(Account).where(Account.email == email)).first() is not None:
            return _fail("That email already has an account. Sign in instead.", 409)
        account = Account(handle=handle, display_name=display_name, role="tester", email=email or None,
                          password_hash=passwords.hash_password(str(password)))
        db.add(account)
        db.flush()
        response = JSONResponse(dtos.me(db, account))
        _sign_in(db, request, response, account, "password")
        db.commit()
        return response
    except IntegrityError:
        db.rollback()
        return _fail("That handle was taken a moment ago. Choose another handle.", 409)
    finally:
        db.close()


@router.post("/password/login")
def password_login(request: Request, payload: Any = Body(default=None)) -> Response:
    if (refused := _guard(request, "login", "20/min")) is not None:
        return refused
    body = _body(payload)
    login = str(body.get("login") or "").strip().lower().lstrip("@")
    password = body.get("password")
    if not login or not isinstance(password, str):
        return _fail("Enter your handle or email and your password.", 422)
    db = new_session()
    try:
        account = db.scalars(select(Account).where((Account.handle == login) | (Account.email == login))).first()
        if not passwords.check(password, account.password_hash if account else None) or account is None:
            return _fail("That handle or password is not right.", 401)
        if account.role == "banned":
            return _fail("This account is suspended.", 403)
        response = JSONResponse(dtos.me(db, account))
        _sign_in(db, request, response, account, "password")
        db.commit()
        return response
    finally:
        db.close()


@router.post("/dev")
def dev_sign_in(request: Request, payload: Any = Body(default=None)) -> Response:
    if not config.DEV_LOGIN or config.PRODUCTION:
        return _fail("Developer sign-in is off on this server.", 404)
    if (refused := _refused(request)) is not None:
        return refused
    body = _body(payload)
    handle = handles.normalize(body.get("handle"))
    if (problem := handles.problem(handle)) is not None:
        return _fail(problem, 422)
    role = body.get("role") or None
    if role is not None and role not in roles.ASSIGNABLE:
        return _fail(f"role must be one of {', '.join(roles.ASSIGNABLE)}", 422)
    db = new_session()
    try:
        account = handles.find(db, handle)
        if account is None:
            account = Account(handle=handle, display_name=handle.replace("-", " ").title(), role=role or "tester")
            db.add(account)
            db.flush()
        elif role is not None and account.role != role:
            account.role = role
            db.flush()
        response = JSONResponse(dtos.me(db, account))
        _sign_in(db, request, response, account, "dev")
        db.commit()
        return response
    finally:
        db.close()


@router.post("/logout")
def logout(request: Request) -> Response:
    if (refused := _refused(request)) is not None:
        return refused
    response = JSONResponse({"ok": True})
    db = new_session()
    try:
        identity.end_session(db, request, response)
        db.commit()
    finally:
        db.close()
    return response
