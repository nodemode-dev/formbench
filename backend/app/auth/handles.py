import re
import secrets

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.account import Account

MIN_LEN = 3
MAX_LEN = 32
RESERVED = frozenset({
    "admin", "administrator", "anonymous", "api", "auth", "embed", "formai", "formranker", "help", "login", "logout", "me",
    "mcp", "moderator", "maintainer", "mod", "nobody", "nodemode", "nodemode-ai", "null", "official", "owner", "root",
    "security", "settings", "signin", "signout", "signup", "staff", "support", "system", "undefined", "visitor",
})
_ALLOWED = re.compile(r"[a-z0-9-]+")


def normalize(raw: object) -> str:
    return str(raw or "").strip().lstrip("@").lower()


def problem(handle: str) -> str | None:
    if not MIN_LEN <= len(handle) <= MAX_LEN:
        return f"A handle is {MIN_LEN} to {MAX_LEN} characters long."
    if not _ALLOWED.fullmatch(handle):
        return "A handle uses lowercase letters, digits and hyphens only."
    if handle[0] == "-" or handle[-1] == "-":
        return "A handle starts and ends with a letter or a digit."
    if "--" in handle:
        return "A handle cannot have two hyphens in a row."
    return None


def find(db: Session, handle: str) -> Account | None:
    return db.scalars(select(Account).where(func.lower(Account.handle) == normalize(handle))).one_or_none()


def taken(db: Session, handle: str) -> bool:
    return db.scalar(select(Account.id).where(func.lower(Account.handle) == normalize(handle))) is not None


def unique(db: Session, base: str) -> str:
    stem = re.sub(r"-{2,}", "-", re.sub(r"[^a-z0-9-]+", "-", normalize(base))).strip("-")[:36].strip("-") or "tester"
    if stem not in RESERVED and not taken(db, stem):
        return stem
    for n in range(2, 1000):
        candidate = f"{stem}-{n}"
        if not taken(db, candidate):
            return candidate
    return f"{stem[:24]}-{secrets.token_hex(4)}"
