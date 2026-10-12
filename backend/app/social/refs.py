from app.engine import targets
from app.engine.commands import CommandError

NUMERIC = ("report", "comment", "poll", "session", "ticket")


def canon(ref: str) -> str:
    kind, key = targets.parse((ref or "").strip())
    if kind in NUMERIC:
        if not key.isdigit():
            raise CommandError(f"{ref} is not a valid {kind} reference; use {kind}:<number>", 422)
        key = str(int(key))
    return f"{kind}:{key}"


def canon_all(refs: list, limit: int) -> list[str]:
    if len(refs) > limit:
        raise CommandError(f"pass at most {limit} targets at a time", 422)
    out: list[str] = []
    seen: set[str] = set()
    for ref in refs:
        if not isinstance(ref, str):
            raise CommandError("targets are strings such as report:12, row:formvis.r001 or product:formvis", 422)
        item = canon(ref)
        if item not in seen:
            seen.add(item)
            out.append(item)
    return out


def split(ref: str | None) -> tuple[str, str]:
    kind, _, key = (ref or "").partition(":")
    return kind, key
