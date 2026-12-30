from typing import Protocol

from app.engine.stage_ids import catalogue_id
from app.stage import family

PACKAGES = {"formdam": "ai.nodemode.dam", "formencoder": "dev.formai.formencoder", "formportal": "studio.formai.portal"}
WHY = ("On Android every Form app is an app of its own, so {name} opens beside FormBench and not inside it. Put the two in split screen, "
       "or switch between them.")


class Phone(Protocol):
    def version(self, package: str) -> str: ...

    def open(self, package: str) -> bool: ...

    def link(self, address: str) -> bool: ...


_held: dict[str, Phone] = {}
_open: set[str] = set()


def use(phone: Phone) -> None:
    _held["phone"] = phone


def package(pid: str) -> str:
    return PACKAGES.get(pid, f"ai.nodemode.{pid}")


def _version(pid: str) -> str:
    phone = _held.get("phone")
    return str(phone.version(package(pid)) or "") if phone else ""


def entry(a: dict) -> dict:
    pid = a["id"]
    version = _version(pid)
    if not version:
        _open.discard(pid)
    running = pid in _open
    return {
        "product": pid, "name": a["name"], "catalogue_id": catalogue_id(pid),
        "ports": {"engine": a["enginePort"], "window": a["windowPort"], "shared_with_formbench": []},
        "installed": {"version": version, "channel": "", "path": package(pid)} if version else None,
        "checkout": "", "can_start": bool(version), "opens_here": False, "why": WHY.format(name=a["name"]) if version else "",
        "strangers": [], "running": running, "version": version if running else "", "engine": False, "window": False, "started_by_formbench": running,
        "run": {"pid": 0, "alive": True, "exit": None, "stopping": False, "where": package(pid), "mode": "window", "lines": []} if running else None,
        "address": "", "base": "", "outside": "", "studio": False, "claim": False, "ready": False,
        "frame": {"state": "unknown", "reason": "", "notes": []},
    }


def list_all(with_claim: bool = False) -> list[dict]:
    return [entry(a) for a in family.apps()]


def status(pid: str, with_claim: bool = False) -> dict:
    return entry(family.app(pid))


def start(pid: str) -> dict:
    a = family.app(pid)
    phone = _held.get("phone")
    if phone is None or not phone.open(package(pid)):
        raise family.FamilyError(f"Android did not open {a['name']}. Open it from the app list, then go on here.")
    _open.add(pid)
    return {"started": True, "where": package(pid)}


def stop(pid: str) -> dict:
    a = family.app(pid)
    if pid not in _open:
        raise family.FamilyError(f"FormBench did not open {a['name']}, so it leaves it alone.")
    _open.discard(pid)
    return {"product": pid, "stopping": False}


def open_link(link: str) -> bool:
    phone = _held.get("phone")
    return bool(phone and link.startswith("formai://") and phone.link(link))
