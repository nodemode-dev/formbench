import re
from typing import Any

from sqlalchemy.orm import Session

from app.core.db import iso, now
from app.models.parity import ParityRelease
from app.tickets import github

NUMBER = re.compile(r"^[vV]?(\d+(?:\.\d+)*)")
FAMILY = "formai.tools"


def numeric(version: Any) -> tuple[int, ...]:
    match = NUMBER.match(str(version or "").strip())
    return tuple(int(part) for part in match.group(1).split(".")) if match else ()


def behind(graded: Any, current: Any) -> bool | None:
    a, b = numeric(graded), numeric(current)
    if len(a) < 2 or len(b) < 2:
        return None
    size = max(len(a), len(b))
    return a + (0,) * (size - len(a)) < b + (0,) * (size - len(b))


def read_catalogue(doc: Any) -> dict[str, dict[str, Any]]:
    if not isinstance(doc, dict) or doc.get("format") != "formai-catalog" or not isinstance(doc.get("products"), list):
        raise ValueError("the app catalogue is not a formai-catalog file")
    out = {}
    for p in doc["products"]:
        if not isinstance(p, dict) or not isinstance(p.get("id"), str):
            continue
        stable = ((p.get("channels") or {}).get("stable") or {}) if isinstance(p.get("channels"), dict) else {}
        version = stable.get("version") if isinstance(stable, dict) else None
        if isinstance(version, str) and numeric(version):
            out[p["id"]] = {"version": version[:40], "date": str(stable.get("published") or "")[:10] or None}
    if not out:
        raise ValueError("the app catalogue names no released version")
    return out


def refresh(rel: ParityRelease) -> None:
    rel.family = {"read_at": iso(now()), "from": FAMILY, "versions": read_catalogue(github.catalogue())}


def current(db: Session, products: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    rel = db.get(ParityRelease, 1)
    family = (rel.family or {}) if rel is not None else {}
    live = family.get("versions") or {}
    out = {}
    for p in products:
        fam, latest = p.get("family") or {}, p.get("latest") or {}
        entry = {"version": fam.get("released") or latest.get("version"), "date": latest.get("date"),
                 "read": fam.get("released_read") or latest.get("read"), "from": "release"}
        found = live.get(p["id"])
        if found and behind(found["version"], entry["version"]) is not True:
            entry = {"version": found["version"], "date": found.get("date"), "read": str(family.get("read_at") or "")[:10], "from": FAMILY}
        if entry["version"]:
            out[p["id"]] = entry
    return out


def standing(tested: dict[str, Any] | None, current_version: dict[str, Any] | None) -> dict[str, Any]:
    graded = (tested or {}).get("version")
    entry = current_version or {}
    if behind(entry.get("version"), graded):
        entry = {"version": graded, "read": (tested or {}).get("date")}
    return {"graded": graded, "current": entry.get("version"), "read": entry.get("read"), "behind": behind(graded, entry.get("version"))}
