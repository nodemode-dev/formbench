import json
from typing import Any
from urllib.parse import urlsplit

import httpx

from app.core import config
from app.engine.commands import CommandError

API = "/api/benchmarks"
PAGE = "/benchmarks/"
LOOPBACK = ("127.0.0.1", "localhost", "::1")
WAIT = httpx.Timeout(60.0, connect=10.0)
MAX_ANSWER = 128 * 1024 * 1024
FILE_WAY = "Save the file and drop it on formai.tools/benchmarks/ later."


def base() -> str:
    url = config.SITE_URL
    parts = urlsplit(url)
    if parts.hostname and (parts.scheme == "https" or (parts.scheme == "http" and parts.hostname in LOOPBACK)):
        return url
    raise CommandError("FB_SITE_URL must be an https address", 500)


def host() -> str:
    return urlsplit(config.SITE_URL).netloc or config.SITE_URL


def page(product: str = "") -> str:
    return f"{config.SITE_URL}{PAGE}{product + '/' if product else ''}"


def own_url(value: Any, product: str) -> str:
    return value if isinstance(value, str) and len(value) <= 500 and value.startswith(config.SITE_URL + "/") else page(product)


def _sentence(body: Any) -> str:
    found = body.get("error") or body.get("detail") if isinstance(body, dict) else ""
    text = " ".join(str(found).split())[:300] if isinstance(found, str) else ""
    return "".join(c for c in text if c.isprintable())


def _minutes(value: str | None) -> str:
    if value and value.isdigit():
        n = max(1, -(-int(value) // 60))
        return f"in {n} minute{'' if n == 1 else 's'}"
    return "in a while"


def call(method: str, path: str, content: bytes | None = None, params: dict[str, str] | None = None,
         more: dict[str, str] | None = None) -> tuple[int, Any, str | None]:
    where = host()
    try:
        with httpx.Client(timeout=WAIT, follow_redirects=False) as client:
            with client.stream(method, base() + API + path, content=content, params=params,
                               headers={"content-type": "application/json", "accept": "application/json", "user-agent": "FormBench", **(more or {})}) as answer:
                raw = bytearray()
                for part in answer.iter_bytes():
                    raw.extend(part)
                    if len(raw) > MAX_ANSWER:
                        raise CommandError(f"{where} sent an answer that is too large to read", 502)
                status, retry = answer.status_code, answer.headers.get("retry-after")
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.ProxyError, httpx.UnsupportedProtocol):
        raise CommandError(f"{where} could not be reached, so nothing was sent. Check your connection and try again.", 502) from None
    except httpx.TimeoutException:
        raise CommandError(f"{where} did not answer in time, so it is not clear whether this arrived. Try again: the same benchmark is never counted "
                           "twice.", 504) from None
    except httpx.HTTPError:
        raise CommandError(f"The connection to {where} broke off, so it is not clear whether this arrived. Try again: the same benchmark is never "
                           "counted twice.", 502) from None
    try:
        body = json.loads(bytes(raw))
    except (ValueError, RecursionError):
        body = None
    return status, body, retry


def refuse(status: int, body: Any, retry: str | None, missing: str) -> None:
    where = host()
    said = _sentence(body)
    if status == 429:
        raise CommandError(f"Too many were sent from your network. Try again {_minutes(retry)}.", 429)
    if status in (404, 405, 501):
        raise CommandError(missing, 503)
    if status in (401, 403):
        raise CommandError(f"{where} refused it{': ' + said if said else '.'}", 403)
    if status == 413:
        raise CommandError(f"{where} says the file is too large. Leave out a picture and try again.", 422)
    if 400 <= status < 500:
        raise CommandError(f"{where} did not accept it{': ' + said if said else ' (' + str(status) + ').'}", 422)
    raise CommandError(f"{where} has a problem just now ({status}){': ' + said if said else '.'} Try again {_minutes(retry or '180')}.", 502)


def body_of(status: int, body: Any, retry: str | None, missing: str) -> dict[str, Any]:
    if status not in (200, 201):
        refuse(status, body, retry, missing)
    if not isinstance(body, dict):
        raise CommandError(f"{host()} gave an answer FormBench cannot read. Try again in a few minutes.", 502)
    return body


def items_of(body: dict[str, Any]) -> list[dict[str, Any]]:
    found = body.get("items")
    if not isinstance(found, list):
        raise CommandError(f"{host()} gave an answer FormBench cannot read. Try again in a few minutes.", 502)
    return [item for item in found if isinstance(item, dict)]
