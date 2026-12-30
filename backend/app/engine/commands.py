import inspect
import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from app.core import config, events, ratelimit
from app.core.db import engine, new_session
from app.models.account import RANK, Account

log = logging.getLogger("formbench.commands")


class CommandError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


@dataclass
class Spec:
    id: str
    label: str
    fn: Callable[..., Any]
    params: dict[str, dict] = field(default_factory=dict)
    group: str = ""
    mutates: bool = True
    description: str = ""
    role: str = "visitor"
    scope: str = "read"
    tool: str = ""
    when: str = ""
    rate: str | None = None
    own: bool = False


@dataclass
class Identity:
    account_id: int | None = None
    scopes: frozenset[str] | None = None
    via: str = "api"
    ip: str = ""
    client: str = ""
    operator: bool = False
    role_cap: str | None = None
    confirmed: bool = False


@dataclass
class Ctx:
    db: Session
    account: Account | None
    via: str
    scopes: frozenset[str] | None
    ip: str
    client: str
    operator: bool = False
    role_cap: str | None = None
    confirmed: bool = False
    events: list[tuple[str, int | None, dict]] = field(default_factory=list)

    @property
    def role(self) -> str:
        if self.operator and self.account is None:
            return "admin"
        role = self.account.role if self.account is not None else "visitor"
        if self.role_cap is not None and RANK.get(role, -1) > RANK.get(self.role_cap, -1):
            return self.role_cap
        return role

    @property
    def account_id(self) -> int | None:
        return self.account.id if self.account is not None else None

    @property
    def owner(self) -> bool:
        return (config.LOCAL and self.scopes is None and self.role_cap is None and self.account is not None
                and self.account.handle == config.OWNER_HANDLE and self.account.role != "banned")

    def at_least(self, role: str) -> bool:
        if self.operator:
            return True
        return RANK.get(self.role, -1) >= RANK[role]

    def require(self, role: str = "tester", own: bool = False) -> Account:
        if self.account is None:
            if self.operator:
                raise CommandError("this command acts as an account: pass --as <handle> on the command line", 400)
            raise CommandError("sign in to do this", 401)
        if not self.at_least("tester" if own and self.owner else role):
            raise CommandError(f"this needs the {role} role", 403)
        return self.account

    def emit(self, event: str, /, audience: int | None = None, **payload: Any) -> None:
        self.events.append((event, audience, payload))


REGISTRY: dict[str, Spec] = {}
SIGNED_OUT = frozenset({"system.info", "settings.get", "account.me"})
_KINDS = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict}


def command(cid: str, label: str, params: dict[str, dict] | None = None, *, mutates: bool = True, description: str = "",
            role: str | None = None, scope: str | None = None, tool: str | None = None, when: str = "", rate: str | None = None,
            own: bool = False) -> Callable:
    def wrap(fn: Callable) -> Callable:
        if cid in REGISTRY:
            raise RuntimeError(f"command registered twice: {cid}")
        REGISTRY[cid] = Spec(
            id=cid, label=label, fn=fn, params=params or {}, group=cid.split(".")[0], mutates=mutates,
            description=description or label, role=role or ("tester" if mutates else "visitor"),
            scope=scope or ("report" if mutates else "read"), tool=tool or cid.replace(".", "_"), when=when, rate=rate, own=own,
        )
        return fn
    return wrap


def _check(spec: Spec, params: dict) -> dict:
    unknown = sorted(set(params) - set(spec.params))
    if unknown:
        raise CommandError(f"{spec.id}: unknown parameter {', '.join(unknown)}; it takes {', '.join(spec.params) or 'none'}", 422)
    out: dict = {}
    for name, schema in spec.params.items():
        if name not in params or params[name] is None:
            if schema.get("required"):
                raise CommandError(f"{spec.id}: {name} is required", 422)
            continue
        value = params[name]
        kind = _KINDS.get(schema.get("type", ""))
        if kind is not None and (not isinstance(value, kind) or (schema.get("type") in ("integer", "number") and isinstance(value, bool))):
            raise CommandError(f"{spec.id}: {name} must be {schema.get('type')}", 422)
        if "enum" in schema and value not in schema["enum"]:
            raise CommandError(f"{spec.id}: {name} must be one of {', '.join(map(str, schema['enum']))}", 422)
        if isinstance(value, str) and "maxLength" in schema and len(value) > int(schema["maxLength"]):
            raise CommandError(f"{spec.id}: {name} is longer than {schema['maxLength']} characters", 422)
        out[name] = value
    return out


def check_params(spec: Spec, params: dict) -> dict:
    return _check(spec, params)


def _authorize(spec: Spec, ctx: Ctx) -> None:
    if ctx.operator:
        return
    if ctx.account is not None and ctx.account.role == "banned" and spec.mutates:
        raise CommandError("this account is suspended", 403)
    if spec.role != "visitor":
        ctx.require(spec.role, spec.own)
    elif ctx.account is None and not config.OPEN_READ and spec.id not in SIGNED_OUT:
        raise CommandError("sign in to see FormBench", 401)
    if ctx.scopes is not None and spec.scope not in ctx.scopes:
        raise CommandError(f"this token lacks the {spec.scope} scope", 403)


def _rate(spec: Spec, ctx: Ctx) -> None:
    if spec.rate is None or ctx.operator:
        return
    who = f"a{ctx.account_id}" if ctx.account_id is not None else f"ip{ctx.ip}"
    if not ratelimit.allow(f"{spec.id}:{who}", spec.rate):
        raise CommandError("too many requests, try again shortly", 429)


def dispatch(cid: str, params: dict | None = None, identity: Identity | None = None) -> Any:
    spec = REGISTRY.get(cid)
    if spec is None:
        raise CommandError(f"Unknown command: {cid}. List them with GET /api/commands or ./formbench cli list", 404)
    ident = identity or Identity()
    args = _check(spec, params or {})
    with slots():
        result, ctx = _run(spec, args, ident)
    for kind, audience, payload in ctx.events:
        events.publish(kind, audience=audience, **payload)
    return result


_slots: threading.BoundedSemaphore | None = None
_slots_guard = threading.Lock()


def slots() -> threading.BoundedSemaphore:
    global _slots
    with _slots_guard:
        if _slots is None:
            size = getattr(engine().pool, "size", None)
            _slots = threading.BoundedSemaphore(max(1, size() if callable(size) else 5))
        return _slots


def _run(spec: Spec, args: dict, ident: Identity) -> tuple[Any, Ctx]:
    db = new_session()
    try:
        account = db.get(Account, ident.account_id) if ident.account_id is not None else None
        ctx = Ctx(db=db, account=account, via=ident.via, scopes=ident.scopes, ip=ident.ip, client=ident.client, operator=ident.operator,
                  role_cap=ident.role_cap, confirmed=ident.confirmed)
        _authorize(spec, ctx)
        _rate(spec, ctx)
        accepted = inspect.signature(spec.fn).parameters
        result = spec.fn(ctx, **{k: v for k, v in args.items() if k in accepted})
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    return result, ctx


def catalogue() -> list[dict]:
    return [
        {"id": s.id, "label": s.label, "group": s.group, "mutates": s.mutates, "params": s.params, "description": s.description,
         "role": s.role, "scope": s.scope, "tool": s.tool, "when": s.when}
        for s in sorted(REGISTRY.values(), key=lambda s: s.id)
    ]
