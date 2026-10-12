import re
from typing import Any

from app.engine.commands import CommandError

STOPWORDS = frozenset("""
about above after again against all almost also always among and any anymore are around as at away back be because been before
being below between both but by can cannot could did does doing done down during each either else even ever every few for from
further get gets getting got had has have having here how however i if in into is it its itself just like make makes many may
me might more most much must my need needs never no nor not now of off often on once one only or other our out over own please
really same seems should since so some still such than that the their them then there these they thing things this those though
through to too under until up upon use used uses using very via was way we well were what when whenever where whether which while
who whom whose why will with within without would yet you your app apps form feature request idea bug issue problem doesn't
""".split())

_WORD = re.compile(r"[a-z0-9]+")
_CODE = re.compile(r"```.*?```|~~~.*?~~~|`[^`\n]*`", re.S)
_MENTION = re.compile(r"(?<![\w@./])@([A-Za-z0-9][A-Za-z0-9_-]{0,39})")
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACE = re.compile(r"\s+")

ENV_LIMITS = {"os": 60, "os_version": 60, "hardware": 200, "notes": 1000}


def stem(word: str) -> str:
    if len(word) > 5 and word.endswith("ing"):
        return word[:-3]
    if len(word) > 4 and word.endswith("ed"):
        return word[:-2]
    if len(word) > 4 and word.endswith(("ches", "shes", "sses", "xes", "zes")):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def words(text: str) -> set[str]:
    return set(_WORD.findall((text or "").lower()))


def tokens(text: str, extra: frozenset[str] | set[str] = frozenset()) -> set[str]:
    out: set[str] = set()
    for word in _WORD.findall((text or "").lower()):
        if len(word) < 3 or word in STOPWORDS or word in extra:
            continue
        out.add(stem(word))
    return out


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    shared = len(a & b)
    return shared / len(a | b) if shared else 0.0


def mentions(body: str) -> list[str]:
    seen: list[str] = []
    for raw in _MENTION.findall(_CODE.sub(" ", body or "")):
        name = raw.rstrip("-_").lower()
        if name and name not in seen:
            seen.append(name)
    return seen


def release_key(value: str | None) -> str:
    text = (value or "").strip().lower()
    if text.startswith("v") and text[1:2].isdigit():
        text = text[1:]
    return text


def clean(value: str | None, limit: int | None = None) -> str:
    text = _CONTROL.sub("", (value or "").replace("\r\n", "\n").replace("\r", "\n")).strip()
    return text[:limit] if limit else text


def line(value: str | None, limit: int | None = None) -> str:
    text = _SPACE.sub(" ", clean(value)).strip()
    return text[:limit] if limit else text


def optional(value: str | None, limit: int) -> str | None:
    text = line(value, limit)
    return text or None


def environment(value: Any) -> dict[str, str]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise CommandError("environment must be an object with os, os_version, hardware and notes", 422)
    out: dict[str, str] = {}
    extra: list[str] = []
    for key, raw in value.items():
        if raw is None or isinstance(raw, (dict, list)):
            continue
        text = (clean if key == "notes" else line)(str(raw), ENV_LIMITS.get(key, 200))
        if not text:
            continue
        if key in ENV_LIMITS:
            out[key] = text
        else:
            extra.append(f"{line(str(key), 40)}: {text}")
    if extra:
        out["notes"] = clean("\n".join(([out["notes"]] if out.get("notes") else []) + extra), ENV_LIMITS["notes"])
    return out
