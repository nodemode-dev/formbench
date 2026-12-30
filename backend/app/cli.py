import json
import os
import sys

import httpx
from sqlalchemy import select

from app.core import agent_keys, db
from app.core.db import new_session
from app.engine import discovery
from app.engine.commands import REGISTRY, CommandError, Identity, catalogue, check_params, dispatch
from app.models.account import Account

ANSWER_SECONDS = 100.0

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


def _in_window(cid: str, params: dict) -> bool:
    found = agent_keys.running_engine()
    if found is None:
        return False
    base, key = found
    print("Answer in the FormBench window: it shows what this does and asks you. It waits 90 seconds.", file=sys.stderr, flush=True)
    try:
        response = httpx.post(f"{base}/api/agent/confirm", json={"command": cid, "args": params}, headers={agent_keys.AGENT_HEADER: key},
                              timeout=httpx.Timeout(ANSWER_SECONDS, connect=5.0), trust_env=False)
        answer = response.json()
    except (httpx.ConnectError, httpx.ConnectTimeout):
        return False
    except (httpx.HTTPError, ValueError):
        raise CommandError("FormBench stopped answering, so nothing was done", 403) from None
    if response.status_code != 200 or not isinstance(answer, dict) or answer.get("window") is False:
        return False
    if not answer.get("allowed"):
        raise CommandError(str(answer.get("reason") or "The FormBench window said no"), 403)
    return True


def _terminal() -> bool:
    return not os.environ.get("FORMBENCH_TERMINAL") and all(stream is not None and stream.isatty() for stream in (sys.stdin, sys.stderr))


def confirm(cid: str, params: dict) -> None:
    from app.routers.agents import visible
    from app.submissions import confirm as confirming

    if _in_window(cid, params):
        return
    if not _terminal():
        raise CommandError("Nothing was done, because nobody could be asked. Open the FormBench window and run this again, or run it yourself in a terminal.", 403)
    asked = confirming.question(cid, params)
    if asked.get("done"):
        return
    word = confirming.WORDS[cid]
    print("\n".join([asked["title"], *(f"  {visible(line)}" for line in asked["lines"])]), file=sys.stderr)
    print(f"Type {word} and press Enter to go on; anything else stops: ", end="", file=sys.stderr, flush=True)
    if sys.stdin.readline().strip().lower() != word:
        raise CommandError("Stopped. Nothing was done.", 403)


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
        ident = _identity(handle)
        if cid in agent_keys.CONFIRMED:
            check_params(REGISTRY[cid], params)
            confirm(cid, params)
            ident.confirmed = True
        result = dispatch(cid, params, ident)
    except CommandError as exc:
        print(f"error ({exc.status}): {exc}", file=sys.stderr)
        return 1
    print(result if isinstance(result, str) else json.dumps(result, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
