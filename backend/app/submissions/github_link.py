import re
from typing import Any

from sqlalchemy.orm import Session

from app.engine import settings
from app.engine.commands import CommandError
from app.models.account import Account
from app.submissions import submission_file

HEADER = "x-formbench-github"
KEY = "github_proof"
PROOF = re.compile(r"[A-Za-z0-9_-]{20,500}\.[A-Za-z0-9_-]{20,100}")
DEVICE_CODE = re.compile(r"[A-Za-z0-9_-]{20,128}")
USER_CODE = re.compile(r"[A-Z0-9]{4}-[A-Z0-9]{4}")
PAGE = "https://github.com/login/device"
UNREADABLE = "{site} gave an answer FormBench cannot read. Try again in a few minutes."


def _count(value: Any, fallback: int, most: int) -> int:
    return min(value, most) if isinstance(value, int) and not isinstance(value, bool) and value > 0 else fallback


def code_of(body: dict[str, Any], site: str) -> dict[str, Any]:
    code, device = body.get("user_code"), body.get("device_code")
    if not (isinstance(code, str) and USER_CODE.fullmatch(code) and isinstance(device, str) and DEVICE_CODE.fullmatch(device)):
        raise CommandError(UNREADABLE.format(site=site), 502)
    return {"user_code": code, "device_code": device, "page": PAGE, "expires_in": _count(body.get("expires_in"), 900, 1800),
            "interval": _count(body.get("interval"), 5, 60)}


def answer_of(body: dict[str, Any], site: str) -> dict[str, Any]:
    status = body.get("status")
    if status == "waiting":
        return {"status": status, "interval": _count(body.get("interval"), 5, 60)}
    if status in ("refused", "expired"):
        return {"status": status}
    number, login, proof = body.get("id"), body.get("login"), body.get("proof")
    if status != "linked" or not isinstance(number, int) or isinstance(number, bool) or number <= 0 or not (
            isinstance(login, str) and submission_file.GITHUB.fullmatch(login) and isinstance(proof, str) and PROOF.fullmatch(proof)):
        raise CommandError(UNREADABLE.format(site=site), 502)
    return {"status": status, "id": number, "login": login, "proof": proof}


def said_by_site(value: Any, github: str | None) -> bool:
    login = value.get("login") if isinstance(value, dict) else None
    return bool(github) and isinstance(login, str) and login.lower() == str(github).lower()


def keep(db: Session, account: Account, found: dict[str, Any]) -> None:
    account.github_id, account.github_login = found["id"], found["login"]
    settings.put(db, KEY, found["proof"], account.id)


def forget(db: Session, account: Account) -> None:
    account.github_id = account.github_login = None
    settings.put(db, KEY, "", account.id)


def proof_for(db: Session, account: Account, github: str | None) -> str:
    kept = str(settings.get(db, KEY) or "")
    given = (github or "").strip().lstrip("@").lower()
    return kept if kept and account.github_login and given == account.github_login.lower() else ""
