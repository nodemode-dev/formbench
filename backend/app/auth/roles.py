from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import config
from app.models.account import RANK, Account

ASSIGNABLE = ("banned", "tester", "verified", "maintainer", "admin")


def bootstrap(account: Account, github_login: str | None) -> str | None:
    if account.role == "banned":
        return None
    names = {account.handle.lower()}
    if github_login:
        names.add(github_login.lower())
    if names & set(config.ADMINS):
        target = "admin"
    elif names & set(config.MAINTAINERS):
        target = "maintainer"
    else:
        return None
    if RANK.get(account.role, -1) >= RANK[target]:
        return None
    account.role = target
    return target


def admin_count(db: Session) -> int:
    return int(db.scalar(select(func.count(Account.id)).where(Account.role == "admin")) or 0)
