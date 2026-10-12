from urllib.parse import urlsplit

from app.engine.commands import CommandError

MAX_NAME = 80
MAX_BIO = 2000
MAX_LINKS = 5
MAX_LABEL = 40
MAX_URL = 300


def clean_name(value: str) -> str:
    text = " ".join(value.split())
    if len(text) > MAX_NAME:
        raise CommandError(f"A display name is at most {MAX_NAME} characters", 422)
    return text


def clean_bio(value: str) -> str:
    text = value.replace("\r\n", "\n").strip()
    if len(text) > MAX_BIO:
        raise CommandError(f"A bio is at most {MAX_BIO} characters", 422)
    return text


def _web_address(url: str) -> bool:
    if len(url) > MAX_URL or any(ch.isspace() or ord(ch) < 32 for ch in url):
        return False
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
    except ValueError:
        return False
    return parts.scheme.lower() in ("http", "https") and "." in host and not parts.username and not parts.password


def clean_links(value: list) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for item in value:
        if not isinstance(item, dict):
            raise CommandError("Each link is an object with a label and a url", 422)
        url = str(item.get("url") or "").strip()
        label = " ".join(str(item.get("label") or "").split())
        if not url and not label:
            continue
        if not url:
            raise CommandError(f"Add a web address for the link {label}", 422)
        if not _web_address(url):
            raise CommandError(f"{url[:80]} is not a web address FormRanker can link to; use one that starts with https://", 422)
        if not label:
            label = (urlsplit(url).hostname or url).removeprefix("www.")
        if len(label) > MAX_LABEL:
            raise CommandError(f"A link label is at most {MAX_LABEL} characters", 422)
        out.append({"label": label, "url": url})
    if len(out) > MAX_LINKS:
        raise CommandError(f"Add at most {MAX_LINKS} links", 422)
    return out
