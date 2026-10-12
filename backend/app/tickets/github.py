import logging
import os
import re
import threading
import time
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

import httpx
import jwt

from app.core import config, lifecycle
from app.version import VERSION

log = logging.getLogger("formranker.tickets.github")

API_VERSION = "2022-11-28"
NOT_CONNECTED = "GitHub is not connected"
TIMEOUT = httpx.Timeout(15.0, connect=5.0)
INSTALLATION_TTL = 3600.0
_REPO = re.compile(
    r"^(?:(?:git\+)?(?:https?|ssh|git)://)?(?:[^@/\s]+@)?(?:(?P<host>[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?::\d+)?)[/:])?"
    r"(?P<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})/(?P<name>[A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:[/?#].*)?$")
_SECRETISH = re.compile(r"\b(?:gh[opsur]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,})\b")
_API_REPO = re.compile(r"/repos/([^/\s]+/[^/\s]+)/?$")


class GitHubError(Exception):
    def __init__(self, message: str, status: int = 0):
        super().__init__(message)
        self.status = status


_lock = threading.Lock()
_client: httpx.Client | None = None
_key: tuple[float, str] | None = None
_installations: dict[str, tuple[int, float]] = {}
_tokens: dict[int, tuple[str, float]] = {}


def mode() -> str | None:
    if config.GITHUB_APP_ID and config.GITHUB_APP_PRIVATE_KEY_FILE:
        return "app"
    if config.GITHUB_TOKEN:
        return "token"
    return None


def _web_hosts() -> set[str]:
    web = (urlsplit(config.GITHUB_WEB).hostname or "github.com").lower()
    return {"github.com", "www.github.com", web}


def parse_repo(value: str | None) -> str | None:
    match = _REPO.match((value or "").strip())
    if match is None:
        return None
    host = (match.group("host") or "").lower().split(":", 1)[0]
    if host and host not in _web_hosts():
        return None
    name = match.group("name")
    if name in (".", ".."):
        return None
    return f"{match.group('owner')}/{name}"


def repo_of_issue(data: dict[str, Any]) -> str | None:
    found = _API_REPO.search(str(data.get("repository_url") or ""))
    if found:
        return parse_repo(found.group(1))
    full = (data.get("repository") or {}).get("full_name") if isinstance(data.get("repository"), dict) else None
    return parse_repo(full) if full else None


def _http() -> httpx.Client:
    global _client
    with _lock:
        if _client is None:
            _client = httpx.Client(timeout=TIMEOUT)
        return _client


@lifecycle.on_shutdown
def close() -> None:
    global _client
    with _lock:
        client, _client = _client, None
    if client is not None:
        client.close()


def forget() -> None:
    with _lock:
        _installations.clear()
        _tokens.clear()


def _scrub(text: str) -> str:
    out = _SECRETISH.sub("***", text)
    with _lock:
        secrets = [token for token, _ in _tokens.values()]
    for secret in [config.GITHUB_TOKEN, *secrets]:
        if secret:
            out = out.replace(secret, "***")
    return out


def _message(resp: httpx.Response) -> str:
    try:
        data = resp.json()
    except ValueError:
        data = None
    text = ""
    if isinstance(data, dict):
        text = str(data.get("message") or "")
        errors = data.get("errors")
        if isinstance(errors, list):
            details = [str(e.get("message") or e.get("code") or "") if isinstance(e, dict) else str(e) for e in errors[:3]]
            details = [d for d in details if d]
            if details:
                text = f"{text} ({'; '.join(details)})" if text else "; ".join(details)
    return _scrub(text or resp.reason_phrase or "no message")[:300]


def _send(method: str, url: str, token: str | None, **kwargs: Any) -> httpx.Response:
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": API_VERSION, "User-Agent": f"FormRanker/{VERSION}"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        return _http().request(method, url, headers=headers, follow_redirects=method == "GET", **kwargs)
    except httpx.TimeoutException:
        raise GitHubError("GitHub did not answer in time", 504) from None
    except httpx.HTTPError as exc:
        raise GitHubError(f"GitHub could not be reached ({type(exc).__name__})", 502) from None


def _result(resp: httpx.Response, what: str) -> Any:
    if resp.status_code >= 400:
        message = _message(resp)
        log.warning("GitHub %s answered %s: %s", what, resp.status_code, message)
        raise GitHubError(f"GitHub answered {resp.status_code}: {message}", resp.status_code)
    if not resp.content:
        return None
    try:
        return resp.json()
    except ValueError:
        raise GitHubError(f"GitHub answered {resp.status_code} without JSON", 502) from None


def _private_key() -> str:
    global _key
    path = config.GITHUB_APP_PRIVATE_KEY_FILE
    try:
        stamp = os.stat(path).st_mtime
        with _lock:
            if _key is not None and _key[0] == stamp:
                return _key[1]
        with open(path, encoding="utf-8") as handle:
            pem = handle.read()
    except OSError:
        raise GitHubError("The GitHub App private key file (FR_GITHUB_APP_PRIVATE_KEY_FILE) could not be read", 500) from None
    with _lock:
        _key = (stamp, pem)
    return pem


def app_jwt() -> str:
    pem = _private_key()
    issued = int(time.time())
    try:
        return jwt.encode({"iat": issued - 60, "exp": issued + 540, "iss": str(config.GITHUB_APP_ID)}, pem, algorithm="RS256")
    except Exception:
        raise GitHubError("The GitHub App private key is not a valid RSA private key", 500) from None


def _installation(repo: str, fresh: bool) -> int:
    key = repo.lower()
    with _lock:
        cached = _installations.get(key)
    if cached is not None and not fresh and cached[1] > time.time():
        return cached[0]
    resp = _send("GET", f"{config.GITHUB_API}/repos/{repo}/installation", app_jwt())
    if resp.status_code == 404:
        raise GitHubError(f"The FormRanker GitHub App is not installed on {repo}", 404)
    data = _result(resp, f"installation lookup for {repo}")
    if not isinstance(data, dict) or not isinstance(data.get("id"), int):
        raise GitHubError("GitHub did not name an installation", 502)
    with _lock:
        _installations[key] = (data["id"], time.time() + INSTALLATION_TTL)
    return data["id"]


def _expiry(value: Any) -> float:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return time.time() + 3000


def _access_token(installation: int) -> str:
    with _lock:
        cached = _tokens.get(installation)
    if cached is not None and cached[1] - 60 > time.time():
        return cached[0]
    data = _result(_send("POST", f"{config.GITHUB_API}/app/installations/{installation}/access_tokens", app_jwt()), "installation token")
    if not isinstance(data, dict) or not isinstance(data.get("token"), str):
        raise GitHubError("GitHub did not return an installation token", 502)
    with _lock:
        _tokens[installation] = (data["token"], _expiry(data.get("expires_at")))
    return data["token"]


def _installation_token(repo: str) -> str:
    installation = _installation(repo, fresh=False)
    try:
        return _access_token(installation)
    except GitHubError as exc:
        if exc.status not in (401, 404):
            raise
        with _lock:
            _installations.pop(repo.lower(), None)
            _tokens.pop(installation, None)
        return _access_token(_installation(repo, fresh=True))


def _auth(repo: str, required: bool) -> str | None:
    how = mode()
    if how == "app":
        try:
            return _installation_token(repo)
        except GitHubError as exc:
            if exc.status != 404:
                raise
            if config.GITHUB_TOKEN:
                return config.GITHUB_TOKEN
            if required:
                raise
            return None
    if how == "token":
        return config.GITHUB_TOKEN
    if required:
        raise GitHubError(NOT_CONNECTED, 503)
    return None


def _repo_url(repo: str, tail: str) -> str:
    return f"{config.GITHUB_API}/repos/{repo}{tail}"


def create_issue(repo: str, title: str, body: str, labels: list[str]) -> dict[str, Any]:
    payload = {"title": title, "body": body, "labels": labels}
    data = _result(_send("POST", _repo_url(repo, "/issues"), _auth(repo, True), json=payload), f"issue creation in {repo}")
    if not isinstance(data, dict) or not isinstance(data.get("number"), int):
        raise GitHubError("GitHub did not return the new issue", 502)
    return data


def get_issue(repo: str, number: int) -> dict[str, Any]:
    data = _result(_send("GET", _repo_url(repo, f"/issues/{number}"), _auth(repo, False)), f"issue {repo}#{number}")
    if not isinstance(data, dict) or not isinstance(data.get("number"), int):
        raise GitHubError(f"GitHub did not return {repo}#{number}", 502)
    return data


def recent_issues(repo: str, limit: int = 50) -> list[dict[str, Any]]:
    params = {"state": "all", "sort": "created", "direction": "desc", "per_page": limit}
    data = _result(_send("GET", _repo_url(repo, "/issues"), _auth(repo, True), params=params), f"issues of {repo}")
    return [i for i in data if isinstance(i, dict) and "pull_request" not in i] if isinstance(data, list) else []


def releases(repo: str, per_page: int = 10) -> list[dict[str, Any]]:
    data = _result(_send("GET", _repo_url(repo, "/releases"), _auth(repo, False), params={"per_page": per_page}), f"releases of {repo}")
    return [r for r in data if isinstance(r, dict)] if isinstance(data, list) else []


def catalogue() -> Any:
    url = config.CATALOGUE_URL
    if not url:
        raise GitHubError("No catalogue URL is configured", 0)
    try:
        resp = _http().get(url, headers={"Accept": "application/json", "User-Agent": f"FormRanker/{VERSION}"}, follow_redirects=True, timeout=10.0)
    except httpx.TimeoutException:
        raise GitHubError("The catalogue did not answer in time", 504) from None
    except httpx.HTTPError as exc:
        raise GitHubError(f"The catalogue could not be reached ({type(exc).__name__})", 502) from None
    if resp.status_code >= 400:
        raise GitHubError(f"The catalogue answered {resp.status_code}", resp.status_code)
    try:
        return resp.json()
    except ValueError:
        raise GitHubError("The catalogue did not answer with JSON", 502) from None
