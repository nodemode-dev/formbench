from datetime import timedelta

from sqlalchemy import case, func, or_, select

from app.auth import dtos, handles, roles, rules
from app.core import security
from app.core.db import now
from app.engine import activity
from app.engine.commands import CommandError, Ctx, command
from app.engine.dto import account_ref, clamp
from app.models.account import SCOPES, Account, ApiToken, Passkey
TOKEN_LIMIT = 50
SCOPE_ROLE = {"maintain": "maintainer", "admin": "admin"}


def _window_only(ctx: Ctx, action: str) -> None:
    if ctx.scopes is not None or ctx.via not in ("window", "cli"):
        raise CommandError(f"{action} only from FormRanker's settings page or the command line, not with an access token", 403)


def _like(text: str) -> str:
    return "%" + text.lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


@command("account.me", "Show the signed-in account", mutates=False, tool="get_me",
         when="Use first to learn which account this session or token acts as, with its role, reputation and unread notifications.")
def me(ctx: Ctx) -> dict | None:
    return None if ctx.account is None else dtos.me(ctx.db, ctx.account)


@command("account.update", "Change your display name, bio or profile links",
         {"display_name": {"type": "string", "maxLength": 80, "description": "Name shown beside the handle; empty shows the handle"},
          "bio": {"type": "string", "maxLength": 2000, "description": "Short markdown bio"},
          "links": {"type": "array", "items": {"type": "object"}, "description": "Up to 5 links as {label, url}; each url starts with https://"}},
         rate="30/hour", tool="update_profile",
         when="Use when the person asks to change their display name, bio or profile links.")
def update(ctx: Ctx, display_name: str | None = None, bio: str | None = None, links: list | None = None) -> dict:
    account = ctx.require("tester")
    if display_name is not None:
        account.display_name = rules.clean_name(display_name)
    if bio is not None:
        account.bio = rules.clean_bio(bio)
    if links is not None:
        account.links = rules.clean_links(links)
    ctx.db.flush()
    return dtos.me(ctx.db, account)


@command("account.get", "Show a tester's public profile",
         {"handle": {"type": "string", "required": True, "maxLength": 41, "description": "The account handle, with or without @"}},
         mutates=False, tool="get_profile",
         when="Use to look up a person's public profile, role, reputation, badges and contribution counts by handle.")
def get(ctx: Ctx, handle: str) -> dict:
    account = handles.find(ctx.db, handle)
    if account is None:
        raise CommandError(f"No account is called @{handles.normalize(handle)}", 404)
    return dtos.profile(ctx.db, account)


@command("accounts.list", "Find accounts by handle, name, email or role",
         {"q": {"type": "string", "maxLength": 120, "description": "Part of a handle, display name, GitHub login or email"},
          "role": {"type": "string", "enum": list(roles.ASSIGNABLE)},
          "limit": {"type": "integer", "description": "1 to 200, default 50"}},
         mutates=False, role="admin", scope="admin", tool="list_accounts",
         when="Use when an admin needs to find accounts by handle, name, email or role, for example before changing a role.")
def list_accounts(ctx: Ctx, q: str | None = None, role: str | None = None, limit: int | None = None) -> list[dict]:
    stmt = select(Account)
    text = (q or "").strip().lstrip("@").lower()
    order = []
    if text:
        pattern = _like(text)
        stmt = stmt.where(or_(*(func.lower(column).like(pattern, escape="\\")
                                for column in (Account.handle, Account.display_name, Account.github_login, Account.email))))
        order.append(case((func.lower(Account.handle) == text, 0), else_=1))
    if role:
        stmt = stmt.where(Account.role == role)
    stmt = stmt.order_by(*order, Account.last_seen_at.desc(), Account.id.desc()).limit(clamp(limit, 1, 200, 50))
    return [account_ref(a) for a in ctx.db.scalars(stmt)]


@command("roles.set", "Change an account's role",
         {"handle": {"type": "string", "required": True, "maxLength": 41},
          "role": {"type": "string", "required": True, "enum": list(roles.ASSIGNABLE)}},
         role="admin", scope="admin", rate="120/hour", tool="set_role",
         when="Use only when an admin asks to promote, demote or suspend a specific account.")
def set_role(ctx: Ctx, handle: str, role: str) -> dict:
    account = handles.find(ctx.db, handle)
    if account is None:
        raise CommandError(f"No account is called @{handles.normalize(handle)}", 404)
    before = account.role
    if before == role:
        return account_ref(account) or {}
    if before == "admin" and roles.admin_count(ctx.db) <= 1:
        raise CommandError("FormRanker needs at least one admin. Make another account an admin first.", 409)
    account.role = role
    ctx.db.flush()
    target = f"account:{account.handle}"
    activity.notify(ctx, account.id, "role.changed", target=target, data={"role": role, "previous": before})
    activity.record(ctx, "role.changed", target=target, data={"role": role, "previous": before}, public=False)
    ctx.emit("reputation", audience=account.id, reputation=account.reputation, role=account.role)
    return account_ref(account) or {}


@command("tokens.list", "List your personal access tokens", mutates=False, role="tester", tool="list_tokens",
         when="Use to see which personal access tokens the account has, their scopes and when each was last used.")
def list_tokens(ctx: Ctx) -> list[dict]:
    account = ctx.require("tester")
    rows = ctx.db.scalars(select(ApiToken).where(ApiToken.account_id == account.id, ApiToken.revoked_at.is_(None))
                          .order_by(ApiToken.created_at.desc(), ApiToken.id.desc()))
    return [dtos.token(t) for t in rows]


@command("tokens.create", "Create a personal access token for an agent",
         {"name": {"type": "string", "required": True, "maxLength": 80, "description": "What the token is for, such as Claude Code on my laptop"},
          "scopes": {"type": "array", "required": True, "items": {"type": "string", "enum": list(SCOPES)},
                     "description": "Any of read, test, report, maintain (maintainers) and admin (admins)"},
          "expires_days": {"type": "integer", "description": "Days until it expires, 1 to 366; leave out for a token that never expires"}},
         role="tester", rate="20/hour", tool="create_token",
         when="Only works from the signed-in window or the command line; an agent should ask the person to create a token in Settings instead.")
def create_token(ctx: Ctx, name: str, scopes: list, expires_days: int | None = None) -> dict:
    account = ctx.require("tester")
    _window_only(ctx, "Create access tokens")
    label = " ".join(name.split())
    if not label:
        raise CommandError("Give the token a name so you can recognise it later", 422)
    wanted: set[str] = set()
    for scope in scopes:
        if not isinstance(scope, str) or scope not in SCOPES:
            raise CommandError(f"{scope!r} is not a scope; use read, test, report, maintain or admin", 422)
        need = SCOPE_ROLE.get(scope)
        if need and not activity.is_at_least(account, need):
            raise CommandError(f"The {scope} scope needs the {need} role", 403)
        wanted.add(scope)
    if not wanted:
        raise CommandError("Choose at least one scope", 422)
    if expires_days is not None and not 1 <= expires_days <= 366:
        raise CommandError("expires_days is 1 to 366; leave it out for a token that never expires", 422)
    stamp = now()
    active = ctx.db.scalar(select(func.count(ApiToken.id)).where(
        ApiToken.account_id == account.id, ApiToken.revoked_at.is_(None), or_(ApiToken.expires_at.is_(None), ApiToken.expires_at > stamp))) or 0
    if active >= TOKEN_LIMIT:
        raise CommandError(f"This account has {TOKEN_LIMIT} active tokens. Revoke one you no longer use first.", 409)
    raw, prefix, digest = security.new_api_token()
    item = ApiToken(account_id=account.id, name=label, prefix=prefix, token_hash=digest, scopes=[s for s in SCOPES if s in wanted],
                    created_at=stamp, expires_at=stamp + timedelta(days=expires_days) if expires_days else None)
    ctx.db.add(item)
    ctx.db.flush()
    return {"token": raw, "info": dtos.token(item)}


@command("tokens.revoke", "Revoke one of your personal access tokens", {"id": {"type": "integer", "required": True}},
         role="tester", tool="revoke_token",
         when="Use when the person asks to revoke a personal access token, for example one that leaked or is no longer used.")
def revoke_token(ctx: Ctx, id: int) -> dict:
    account = ctx.require("tester")
    item = ctx.db.get(ApiToken, id)
    if item is None or item.account_id != account.id or item.revoked_at is not None:
        raise CommandError("That token was not found", 404)
    item.revoked_at = now()
    return {"ok": True}


def _own_passkey(ctx: Ctx, passkey_id: int) -> Passkey:
    account = ctx.require("tester")
    item = ctx.db.get(Passkey, passkey_id)
    if item is None or item.account_id != account.id:
        raise CommandError("That passkey was not found", 404)
    return item


@command("passkeys.list", "List the passkeys that sign in to your account", mutates=False, role="tester", tool="list_passkeys",
         when="Use to see which passkeys can sign in to the account and when each was last used.")
def list_passkeys(ctx: Ctx) -> list[dict]:
    account = ctx.require("tester")
    rows = ctx.db.scalars(select(Passkey).where(Passkey.account_id == account.id).order_by(Passkey.created_at, Passkey.id))
    return [dtos.passkey(p) for p in rows]


@command("passkeys.rename", "Rename one of your passkeys",
         {"id": {"type": "integer", "required": True}, "name": {"type": "string", "required": True, "maxLength": 80}},
         role="tester", rate="60/hour", tool="rename_passkey",
         when="Use when the person asks to give one of their passkeys a clearer name.")
def rename_passkey(ctx: Ctx, id: int, name: str) -> dict:
    item = _own_passkey(ctx, id)
    label = " ".join(name.split())
    if not label:
        raise CommandError("Give the passkey a name", 422)
    item.name = label
    return dtos.passkey(item)


@command("passkeys.remove", "Remove one of your passkeys", {"id": {"type": "integer", "required": True}},
         role="tester", tool="remove_passkey",
         when="Only works from the signed-in window or the command line; use when the person asks to remove a passkey they no longer use.")
def remove_passkey(ctx: Ctx, id: int) -> dict:
    item = _own_passkey(ctx, id)
    _window_only(ctx, "Remove passkeys")
    account = ctx.require("tester")
    remaining = ctx.db.scalar(select(func.count(Passkey.id)).where(Passkey.account_id == account.id)) or 0
    if account.github_id is None and remaining <= 1:
        raise CommandError("This passkey is the only way to sign in to this account. Add another passkey before removing it.", 409)
    ctx.db.delete(item)
    return {"ok": True}
