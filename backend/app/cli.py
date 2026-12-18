import json
import sys

from sqlalchemy import select

from app.core import db
from app.core.db import new_session
from app.engine import discovery
from app.engine.commands import CommandError, Identity, catalogue, dispatch
from app.models.account import Account

USAGE = """usage: ./formbench cli list [group]
       ./formbench cli <command.id> [key=value ...] [--json '{...}'] [--as handle]

Values are read as JSON when they parse (numbers, true, false, null, [..], {..}) and as text otherwise."""


def _value(text: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return text


def _identity(handle: str | None) -> Identity:
    ident = Identity(via="cli", operator=True, client="cli")
    if handle:
        session = new_session()
        try:
            account = session.scalars(select(Account).where(Account.handle == handle)).one_or_none()
        finally:
            session.close()
        if account is None:
            raise SystemExit(f"no account with handle {handle}")
        ident.account_id = account.id
    return ident


def main(argv: list[str]) -> int:
    if not argv or argv[0] in ("-h", "--help", "help"):
        print(USAGE)
        return 0
    discovery.load_commands()
    report = db.create_all()
    if argv[0] not in ("migrate", "list"):
        from app.engine import cmd_parity

        cmd_parity.release_on_startup()
    if argv[0] == "migrate":
        print(json.dumps(report, indent=2))
        return 0
    if argv[0] == "list":
        group = argv[1] if len(argv) > 1 else None
        for c in catalogue():
            if group and c["group"] != group:
                continue
            print(f"{c['id']:<34} {c['role']:<10} {c['label']}")
        return 0
    cid, rest = argv[0], argv[1:]
    params: dict = {}
    handle = None
    i = 0
    while i < len(rest):
        arg = rest[i]
        if arg == "--as" and i + 1 < len(rest):
            handle = rest[i + 1]
            i += 2
            continue
        if arg == "--json" and i + 1 < len(rest):
            params.update(json.loads(rest[i + 1]))
            i += 2
            continue
        key, sep, val = arg.partition("=")
        if not sep:
            print(f"expected key=value, got {arg!r}\n\n{USAGE}", file=sys.stderr)
            return 2
        params[key] = _value(val)
        i += 1
    try:
        result = dispatch(cid, params, _identity(handle))
    except CommandError as exc:
        print(f"error ({exc.status}): {exc}", file=sys.stderr)
        return 1
    print(result if isinstance(result, str) else json.dumps(result, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
