import hashlib
import hmac
import platform
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import config
from app.core.db import iso
from app.engine.commands import CommandError
from app.models.account import Account
from app.models.core import Attachment
from app.models.parity import Comparison, Product, Row, ShippedRow
from app.models.testing import Result, TestSession
from app.parity import release
from app.reports import uploads
from app.submissions import submission_file
from app.testing import scope
from app.version import VERSION

SYSTEM_WORDS = (("Android", ("android",)), ("macOS", ("macos", "mac os", "os x", "osx", "darwin", "macintosh")), ("Windows", ("windows", "win10", "win11")),
                ("Linux", ("linux", "ubuntu", "debian", "fedora", "arch", "mint", "suse", "nixos", "rocky", "centos")))
PLATFORMS = {"Darwin": "macOS", "Windows": "Windows", "Linux": "Linux"}
MACHINES = {"x86_64": "x64", "amd64": "x64", "aarch64": "arm64", "arm64": "arm64"}
LEFT_OUT = ("rows", "notes", "suggestions", "pictures")


@dataclass
class Draft:
    session: TestSession
    product: Product
    sid: str
    parity_release: str
    system: dict[str, str]
    scope: dict[str, Any] | None = None
    rows: list[dict[str, Any]] = field(default_factory=list)
    pictures: dict[str, bytes] = field(default_factory=dict)

    def document(self, name: str, github: str | None) -> dict[str, Any]:
        s = self.session
        agent = s.agent or {}
        return submission_file.build(
            sid=self.sid, product=self.product.id, version=s.release, parity_release=self.parity_release, formbench_version=VERSION, system=self.system,
            started_at=stamp(s.started_at), finished_at=stamp(s.finished_at), mode=s.mode,
            agent={"client": agent.get("client") or "unknown", "model": agent.get("model") or ""} if s.mode == "agent" else None,
            name=name, github=github,
            results=[{"row": r["row"], "observed": r["observed"], "guided": r["guided"], "command_seen": r["command_seen"],
                      "note": r["note"] if r["note_sent"] else "", "suggestion": r["suggestion"] if r["suggestion_sent"] else None}
                     for r in self.rows if r["sent"]],
            pictures=self.pictures, scope=self.scope)


def stamp(value: datetime | None) -> str:
    return (iso(value) or "").replace("Z", "+00:00")


def submission_id(session: TestSession) -> str:
    seed = f"formbench-submission:{session.id}:{session.started_at.isoformat()}".encode()
    return str(uuid.UUID(bytes=hmac.new(config.secret_key().encode(), seed, hashlib.sha256).digest()[:16], version=4))


def _here() -> dict[str, str]:
    system = "Android" if config.ANDROID else PLATFORMS.get(platform.system(), "")
    version = ""
    if system == "Android" and hasattr(platform, "android_ver"):
        version = platform.android_ver().release
    elif system == "macOS":
        version = platform.mac_ver()[0]
    elif system == "Windows":
        version = platform.release()
    elif system == "Linux":
        try:
            found = platform.freedesktop_os_release()
            version = f"{found.get('NAME', '')} {found.get('VERSION_ID', '')}".strip()
        except OSError:
            version = ""
    machine = platform.machine().lower()
    return {"os": system, "os_version": version[:40], "arch": MACHINES.get(machine, machine)[:20]}


def system_of(session: TestSession) -> dict[str, str]:
    env = session.environment or {}
    said = str(env.get("os") or "").strip()
    here = _here()
    lower = said.lower()
    named = next((name for name, words in SYSTEM_WORDS if any(word in lower for word in words)), "") if said else here["os"]
    if not named:
        raise CommandError(f"This session says it ran on {said or 'a system FormBench does not know'}. A benchmark can name macOS, Windows, Linux or Android.",
                           422)
    same = named == here["os"]
    return {"os": named, "os_version": submission_file.plain(env.get("os_version"), 40) or (here["os_version"] if same else ""),
            "arch": here["arch"] if same else ""}


def hidden_details(data: bytes, kind: str | None) -> bool:
    if kind == "image/jpeg":
        at = 2
        while at + 4 <= len(data) and data[at] == 0xFF and data[at + 1] not in (0xD9, 0xDA):
            size = int.from_bytes(data[at + 2:at + 4], "big")
            if data[at + 1] in (0xE1, 0xED, 0xFE):
                return True
            at += 2 + max(2, size)
        return False
    if kind == "image/png":
        at = 8
        while at + 8 <= len(data):
            if data[at + 4:at + 8] in (b"eXIf", b"tEXt", b"iTXt", b"zTXt"):
                return True
            at += 12 + int.from_bytes(data[at:at + 4], "big")
        return False
    if kind == "image/webp":
        at = 12
        while at + 8 <= len(data):
            if data[at:at + 4] in (b"EXIF", b"XMP "):
                return True
            size = int.from_bytes(data[at + 4:at + 8], "little")
            at += 8 + size + size % 2
    return False


def trouble_of(data: bytes) -> str:
    kind = submission_file.picture_type(data)
    if kind is None:
        return "type"
    if len(data) > submission_file.MAX_SHOT_BYTES:
        return "size"
    return "details" if hidden_details(data, kind) else ""


TROUBLE = {
    "type": "is not a PNG, JPEG or WebP",
    "size": "is larger than 1.5 MB",
    "details": "still holds hidden details, such as a camera's or a place",
    "gone": "is no longer on this computer",
}


def _row_lists(value: Any) -> dict[str, set[str]]:
    given = value or {}
    unknown = sorted(set(given) - set(LEFT_OUT))
    if unknown or not all(isinstance(v, list) and all(isinstance(x, str) for x in v) for v in given.values()):
        raise CommandError("leave_out takes rows, notes, suggestions and pictures, each a list of row ids", 422)
    return {key: set(given.get(key) or []) for key in LEFT_OUT}


def _copies(value: Any) -> dict[str, int]:
    given = value or {}
    if not all(isinstance(k, str) and isinstance(v, int) and not isinstance(v, bool) for k, v in given.items()):
        raise CommandError("copies takes an attachment id for each row id", 422)
    return dict(given)


def finished_session(db: Session, account: Account, session_id: int) -> TestSession:
    found = db.get(TestSession, session_id)
    if found is None or found.account_id != account.id:
        raise CommandError(f"Test session {session_id} was not found", 404)
    if found.status == "open":
        raise CommandError("Finish this session first, then submit it", 409)
    if found.status != "finished" or found.finished_at is None:
        raise CommandError("This session was abandoned, so there is nothing to submit", 409)
    return found


def gather(db: Session, account: Account, session_id: int, leave_out: Any = None, copies: Any = None) -> Draft:
    session = finished_session(db, account, session_id)
    product = db.get(Product, session.product_id)
    loaded = release.current(db)
    comparison = db.scalars(select(Comparison).where(Comparison.product_id == session.product_id)).one_or_none()
    if product is None or loaded is None or comparison is None or not comparison.release_version:
        raise CommandError("This app is not in the parity release FormBench has loaded, so its results cannot be submitted", 409)
    out = _row_lists(leave_out)
    swaps = _copies(copies)
    draft = Draft(session=session, product=product, sid=submission_id(session), parity_release=loaded.version, system=system_of(session),
                  scope=scope.for_file(db, session))
    results = {r.row_id: r for r in db.scalars(select(Result).where(Result.session_id == session.id)).all()}
    rows = {r.id: r for r in db.scalars(select(Row).where(Row.id.in_(list(results)))).all()} if results else {}
    shipped = set(db.scalars(select(ShippedRow.row_id).where(ShippedRow.row_id.in_(list(results)))).all()) if results else set()
    wanted = {a for r in results.values() for a in r.attachments or []} | set(swaps.values())
    files = {a.id: a for a in db.scalars(select(Attachment).where(Attachment.id.in_(wanted), Attachment.account_id == account.id)).all()} if wanted else {}
    for row_id in sorted(results, key=lambda rid: (rows[rid].position if rid in rows else 0, rid)):
        result, row = results[row_id], rows.get(row_id)
        known = row is not None and row_id in shipped and not row.retired_in
        note = submission_file.plain(result.note, submission_file.MAX_NOTE, lines=True)
        full = submission_file.plain(result.note, 10**6, lines=True)
        suggestion = submission_file.suggestion_of(result.suggestion)
        item = {
            "row": row_id, "feature": row.feature if row is not None else row_id, "observed": result.observed, "guided": bool(result.guided),
            "command_seen": bool(result.command_seen), "sent": known and row_id not in out["rows"], "known": known,
            "note": note, "note_length": len(full), "note_sent": bool(note) and row_id not in out["notes"], "suggestion": suggestion,
            "suggestion_sent": suggestion is not None and row_id not in out["suggestions"], "picture": None,
        }
        images = [files[a] for a in result.attachments or [] if a in files and files[a].mime.startswith("image/")]
        if images:
            copy = files.get(swaps.get(row_id, 0))
            chosen = copy if copy is not None and copy.mime.startswith("image/") else images[0]
            path = uploads.locate(chosen.path)
            data = path.read_bytes() if path is not None else b""
            trouble = trouble_of(data) if data else "gone"
            going = item["sent"] and row_id not in out["pictures"]
            item["picture"] = {
                "original": images[0].id, "id": chosen.id, "url": f"/api/attachments/{chosen.id}/{chosen.name}", "size": chosen.size, "width": chosen.width,
                "height": chosen.height, "copy": chosen is copy, "trouble": trouble, "sent": going, "more": len(images) - 1}
            if going and not trouble:
                draft.pictures[row_id] = data
        draft.rows.append(item)
    return draft


def problem_of(draft: Draft) -> dict[str, str] | None:
    going = [r for r in draft.rows if r["sent"]]
    if not any(r["observed"] != "skip" for r in going):
        return {"code": "nothing_tested", "message": "Nothing is left to send. Keep at least one result that is not skipped."}
    stuck = next((r for r in going if r["picture"] and r["picture"]["sent"] and r["picture"]["trouble"]), None)
    if stuck is not None:
        return {"code": "picture", "message": f"The picture on {stuck['row']} {TROUBLE[stuck['picture']['trouble']]}. Leave it out, or submit from the "
                                              "FormBench window, which makes a smaller copy."}
    extra = len(draft.pictures) - submission_file.MAX_SHOTS
    if extra > 0:
        return {"code": "pictures", "message": f"At most {submission_file.MAX_SHOTS} pictures go with a benchmark. Leave out {extra} more."}
    return None


def finished_document(draft: Draft, name: str, github: str | None) -> dict[str, Any]:
    problem = problem_of(draft)
    if problem is not None:
        raise CommandError(problem["message"], 422)
    try:
        return draft.document(name, github)
    except submission_file.Refused as err:
        raise CommandError(str(err), 422) from None
