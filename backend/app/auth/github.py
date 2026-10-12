import re
from dataclasses import dataclass
from urllib.parse import urlencode, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import handles, roles
from app.core import config
from app.models.account import Account

SCOPE = "read:user user:email"
TIMEOUT = httpx.Timeout(10.0, connect=5.0)
API_HEADERS = {"Accept": "application/vnd.github+json", "User-Agent": "FormRanker", "X-GitHub-Api-Version": "2022-11-28"}
LOGIN = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})")


class GitHubError(Exception):
    pass


@dataclass
class GitHubProfile:
    id: int
    login: str
    name: str
    avatar_url: str | None
    email: str | None


def configured() -> bool:
    return bool(config.GITHUB_CLIENT_ID and config.GITHUB_CLIENT_SECRET)


def redirect_uri() -> str:
    return f"{config.PUBLIC_URL}/api/auth/github/callback"


def authorize_url(state: str) -> str:
    query = urlencode({"client_id": config.GITHUB_CLIENT_ID, "redirect_uri": redirect_uri(), "scope": SCOPE, "state": state})
    return f"{config.GITHUB_WEB}/login/oauth/authorize?{query}"


def _json(response: httpx.Response, what: str):
    if response.status_code != 200:
        raise GitHubError(f"{what} answered {response.status_code}")
    try:
        return response.json()
    except ValueError as exc:
        raise GitHubError(f"{what} did not answer JSON") from exc


def exchange(code: str) -> str:
    data = {"client_id": config.GITHUB_CLIENT_ID, "client_secret": config.GITHUB_CLIENT_SECRET, "code": code, "redirect_uri": redirect_uri()}
    try:
        with httpx.Client(timeout=TIMEOUT) as client:
            response = client.post(f"{config.GITHUB_WEB}/login/oauth/access_token", data=data,
                                   headers={"Accept": "application/json", "User-Agent": "FormRanker"})
    except httpx.HTTPError as exc:
        raise GitHubError(f"token exchange failed: {type(exc).__name__}") from exc
    body = _json(response, "token exchange")
    token = body.get("access_token") if isinstance(body, dict) else None
    if not isinstance(token, str) or not token:
        raise GitHubError(f"token exchange refused: {body.get('error') if isinstance(body, dict) else 'no token'}")
    return token


def _avatar(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > 400:
        return None
    parts = urlsplit(value)
    return value if parts.scheme in ("https", "http") and parts.netloc else None


def _primary_email(items: object) -> str | None:
    if not isinstance(items, list):
        return None
    for item in items:
        if isinstance(item, dict) and item.get("primary") and item.get("verified") and isinstance(item.get("email"), str):
            email = item["email"].strip()
            return email if 3 <= len(email) <= 200 and "@" in email else None
    return None


def fetch_profile(token: str) -> GitHubProfile:
    try:
        with httpx.Client(timeout=TIMEOUT, headers={**API_HEADERS, "Authorization": f"Bearer {token}"}) as client:
            user = _json(client.get(f"{config.GITHUB_API}/user"), "GitHub user")
            emails = client.get(f"{config.GITHUB_API}/user/emails")
    except httpx.HTTPError as exc:
        raise GitHubError(f"profile request failed: {type(exc).__name__}") from exc
    if not isinstance(user, dict):
        raise GitHubError("GitHub user was not an object")
    uid, login = user.get("id"), user.get("login")
    if not isinstance(uid, int) or isinstance(uid, bool) or uid <= 0 or not isinstance(login, str) or not LOGIN.fullmatch(login):
        raise GitHubError("GitHub user had no usable id or login")
    name = user.get("name") if isinstance(user.get("name"), str) else ""
    email = None
    if emails.status_code == 200:
        try:
            email = _primary_email(emails.json())
        except ValueError:
            email = None
    return GitHubProfile(id=uid, login=login, name=" ".join(name.split())[:80], avatar_url=_avatar(user.get("avatar_url")), email=email)


def _create(db: Session, profile: GitHubProfile) -> Account:
    for _attempt in range(3):
        account = Account(handle=handles.unique(db, profile.login), display_name=profile.name or profile.login, github_id=profile.id,
                          github_login=profile.login, role="tester")
        try:
            with db.begin_nested():
                db.add(account)
                db.flush()
            return account
        except IntegrityError:
            existing = db.scalars(select(Account).where(Account.github_id == profile.id)).one_or_none()
            if existing is not None:
                return existing
    raise GitHubError("could not create an account for this GitHub user")


def upsert(db: Session, profile: GitHubProfile) -> Account:
    account = db.scalars(select(Account).where(Account.github_id == profile.id)).one_or_none()
    if account is None:
        account = _create(db, profile)
    else:
        current = " ".join((account.display_name or "").split()).lower()
        defaults = {"", account.handle.lower(), (account.github_login or "").lower()}
        if profile.name and current in defaults:
            account.display_name = profile.name
    account.github_login = profile.login
    account.avatar_url = profile.avatar_url
    if profile.email:
        account.email = profile.email
    roles.bootstrap(account, profile.login)
    db.flush()
    return account
