import base64
import binascii
import hashlib
import json
import re
import struct
import unicodedata
from collections.abc import Collection
from datetime import datetime
from typing import Any

FORMAT = "formbench-submission"
FORMAT_VERSION = 1
SUFFIX = ".formbench.json"
MAX_BYTES = 8 * 1024 * 1024
MAX_RESULTS = 400
MAX_SHOTS = 20
MAX_SHOT_BYTES = 1536 * 1024
MAX_SIDE = 16384
MAX_NOTE = 1000
MAX_SUGGESTION = 1000
MAX_NAME = 40
MAX_ROWS = 10_000
MAX_CATEGORIES = 60
OBSERVED = ("works", "partial", "broken", "missing", "skip")
SUGGESTIONS = ("improve", "setting", "grade", "check")
SCOPES = ("all", "grades", "categories", "chosen")
SCOPE_GRADES = ("full", "partial", "none")
SYSTEMS = ("macOS", "Windows", "Linux", "Android")
MODES = ("manual", "agent")
TYPES = {"image/png": (".png",), "image/jpeg": (".jpg", ".jpeg"), "image/webp": (".webp",)}

KEYS = ("format", "format_version", "id", "product", "version", "parity_release", "formbench_version", "system", "started_at", "finished_at",
        "mode", "agent", "tester", "results", "shots")
MORE_KEYS = ("scope",)
SCOPE_KEYS = ("kind", "rows", "of")
SYSTEM_KEYS = ("os", "os_version", "arch")
AGENT_KEYS = ("client", "model")
TESTER_KEYS = ("name", "github")
RESULT_KEYS = ("row", "observed", "guided", "command_seen", "note", "shot")
MORE_RESULT_KEYS = ("suggestion",)
SUGGESTION_KEYS = ("kind", "text")
SHOT_KEYS = ("name", "type", "sha256", "data")

UUID4 = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
PRODUCT = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
VERSION = re.compile(r"[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}")
RELEASE = re.compile(r"\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d{1,3})?")
ROW = re.compile(r"[a-z0-9][a-z0-9-]{0,39}\.[a-z0-9][a-z0-9-]{0,39}")
CATEGORY = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
SHOT_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,47}\.(?:png|jpg|jpeg|webp)")
GITHUB = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}")
SHA256 = re.compile(r"[0-9a-f]{64}")
STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})")
REORDERING = frozenset("\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
SOF = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}


class Refused(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _need(ok: Any, code: str, message: str) -> None:
    if not ok:
        raise Refused(code, message)


def _shown(value: Any) -> str:
    return json.dumps(str(value)[:60])


def _match(pattern: re.Pattern[str], value: Any) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _hidden(char: str, lines: bool) -> bool:
    if char in REORDERING:
        return True
    if lines and char in "\n\t":
        return False
    return unicodedata.category(char) in ("Cc", "Cs", "Zl", "Zp")


def plain(value: Any, limit: int, lines: bool = False) -> str:
    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n")
    text = "".join(c for c in text if not _hidden(c, True))
    if not lines:
        text = " ".join(text.split())
    return text.strip()[:limit].strip()


def _text(value: Any, limit: int, what: str, lines: bool = False, empty: bool = True) -> None:
    _need(isinstance(value, str), "text", f"{what} must be text.")
    _need(len(value) <= limit, "text", f"{what} is longer than {limit} characters.")
    _need(empty or value.strip(), "text", f"{what} is empty.")
    _need(not any(_hidden(c, lines) for c in value), "text", f"{what} holds characters that cannot be shown.")


def _keys(value: Any, keys: tuple[str, ...], what: str, more: tuple[str, ...] = (), code: str = "keys") -> None:
    _need(isinstance(value, dict), code, f"{what} must be an object.")
    unknown = sorted(_shown(k) for k in value if k not in keys and k not in more)
    _need(not unknown, code, f"{what} has keys this format does not know: {', '.join(unknown[:5])}.")
    missing = [k for k in keys if k not in value]
    _need(not missing, code, f"{what} is missing {', '.join(missing)}.")


def _pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in pairs:
        _need(key not in out, "json", f"The key {_shown(key)} appears twice.")
        out[key] = value
    return out


def _constant(_: str) -> None:
    raise Refused("json", "This is not a JSON file.")


def read(raw: bytes) -> dict[str, Any]:
    _need(len(raw) <= MAX_BYTES, "too_big", "The file is larger than 8 MB.")
    try:
        found = json.loads(raw.decode("utf-8"), object_pairs_hook=_pairs, parse_constant=_constant)
    except Refused:
        raise
    except (ValueError, RecursionError):
        raise Refused("json", "This is not a JSON file.") from None
    return check(found)


def dump(doc: dict[str, Any]) -> bytes:
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def digest(doc: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


def file_name(doc: dict[str, Any]) -> str:
    return f"{doc['product']}-{doc['version']}-{doc['id'][:8]}{SUFFIX}"


def when(value: Any, what: str) -> datetime:
    _need(_match(STAMP, value), "time", f"{what} must be a date and time with its offset, such as 2026-12-24T15:02:00+00:00.")
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        raise Refused("time", f"{what} is not a real date and time.") from None


def _size_png(data: bytes) -> tuple[int, int] | None:
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or len(data) < 33 or data[12:16] != b"IHDR" or data[-8:-4] != b"IEND":
        return None
    return struct.unpack(">II", data[16:24])


def _size_webp(data: bytes) -> tuple[int, int] | None:
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP" or len(data) < 30 or int.from_bytes(data[4:8], "little") + 8 > len(data):
        return None
    kind = data[12:16]
    if kind == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
        return struct.unpack("<H", data[26:28])[0] & 0x3FFF, struct.unpack("<H", data[28:30])[0] & 0x3FFF
    if kind == b"VP8L" and data[20] == 0x2F:
        bits = int.from_bytes(data[21:25], "little")
        return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    if kind == b"VP8X":
        return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
    return None


def _size_jpeg(data: bytes) -> tuple[int, int] | None:
    if not data.startswith(b"\xff\xd8\xff"):
        return None
    at = 2
    while at + 9 <= len(data):
        if data[at] != 0xFF:
            return None
        marker = data[at + 1]
        if marker == 0xFF:
            at += 1
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD8:
            at += 2
            continue
        if marker in (0xD9, 0xDA):
            return None
        if marker in SOF:
            height, width = struct.unpack(">HH", data[at + 5:at + 9])
            return width, height
        at += 2 + max(2, struct.unpack(">H", data[at + 2:at + 4])[0])
    return None


SIZES = {"image/png": _size_png, "image/jpeg": _size_jpeg, "image/webp": _size_webp}


def picture_type(data: bytes) -> str | None:
    for kind, size in SIZES.items():
        found = size(data)
        if found is not None and all(0 < side <= MAX_SIDE for side in found):
            return kind
    return None


def picture(shot: dict[str, Any]) -> bytes:
    name = shot["name"]
    data = shot["data"]
    _need(isinstance(data, str) and data, "picture", f"The picture {name} is empty.")
    _need(len(data) <= (MAX_SHOT_BYTES + 2) // 3 * 4, "picture_size", f"The picture {name} is larger than 1.5 MB.")
    try:
        raw = base64.b64decode(data.encode("ascii"), validate=True)
    except (binascii.Error, ValueError):
        raise Refused("picture", f"The picture {name} is not base64.") from None
    _need(len(raw) <= MAX_SHOT_BYTES, "picture_size", f"The picture {name} is larger than 1.5 MB.")
    _need(_match(SHA256, shot["sha256"]) and hashlib.sha256(raw).hexdigest() == shot["sha256"], "picture_sha",
          f"The picture {name} does not match its SHA-256.")
    _need(picture_type(raw) == shot["type"], "picture_type", f"The picture {name} is not the {shot['type']} it says it is.")
    return raw


def _check_head(doc: dict[str, Any]) -> None:
    _need(doc["format"] == FORMAT, "format", "This is not a FormBench benchmark file.")
    _need(doc["format_version"] == FORMAT_VERSION and not isinstance(doc["format_version"], (bool, float)), "format",
          "This benchmark file has a format version this checker does not know.")
    _need(_match(UUID4, doc["id"]), "id", "The id must be a version 4 UUID in lower case.")
    _need(_match(PRODUCT, doc["product"]), "product", "The product must be an app id such as formlit.")
    _need(_match(VERSION, doc["version"]), "version", "The version must be an app version such as 0.64.1.")
    _need(_match(RELEASE, doc["parity_release"]), "parity_release", "The parity release must look like 2026.12.25.")
    _need(_match(VERSION, doc["formbench_version"]), "version", "The FormBench version must look like 0.14.0.")
    system = doc["system"]
    _keys(system, SYSTEM_KEYS, "The system")
    _need(system["os"] in SYSTEMS, "system", f"The system must be one of {', '.join(SYSTEMS)}.")
    _text(system["os_version"], 40, "The system version")
    _text(system["arch"], 20, "The processor")
    started = when(doc["started_at"], "The start")
    finished = when(doc["finished_at"], "The end")
    _need(started <= finished, "time", "The benchmark ends before it starts.")


def _check_people(doc: dict[str, Any]) -> None:
    _need(doc["mode"] in MODES, "mode", "The mode must be manual or agent.")
    agent = doc["agent"]
    if doc["mode"] == "agent":
        _keys(agent, AGENT_KEYS, "The agent")
        _text(agent["client"], 80, "The agent's client", empty=False)
        _text(agent["model"], 80, "The agent's model")
    else:
        _need(agent is None, "agent", "Only a benchmark run by an agent names one.")
    tester = doc["tester"]
    _keys(tester, TESTER_KEYS, "The tester")
    _text(tester["name"], MAX_NAME, "The tester's name", empty=False)
    _need(tester["name"] == tester["name"].strip(), "text", "The tester's name starts or ends with a space.")
    _need(tester["github"] is None or _match(GITHUB, tester["github"]), "github", "The GitHub name is not a GitHub login.")


def _whole(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def check_scope(doc: dict[str, Any]) -> None:
    if "scope" not in doc:
        return
    scope = doc["scope"]
    kind = scope.get("kind") if isinstance(scope, dict) else None
    _need(isinstance(kind, str) and kind in SCOPES, "scope", f"The scope must be one of {', '.join(SCOPES)}.")
    named = (kind,) if kind in ("grades", "categories") else ()
    _keys(scope, SCOPE_KEYS + named, "The scope", code="scope")
    for key in named:
        found = scope[key]
        _need(isinstance(found, list) and 0 < len(found) <= MAX_CATEGORIES, "scope", f"The scope names no {key}, or too many.")
        fits = all(isinstance(v, str) and v in SCOPE_GRADES for v in found) if key == "grades" else all(_match(CATEGORY, v) for v in found)
        _need(fits, "scope", f"The scope names {key} this format does not know.")
        _need(len(found) == len(set(found)), "scope", f"The scope names {key} twice.")
    _need(_whole(scope["rows"]) and _whole(scope["of"]) and 1 <= scope["rows"] <= scope["of"] <= MAX_ROWS, "scope",
          "The scope must count its rows, and no more of them than the app has.")


def _check_suggestion(item: dict[str, Any]) -> None:
    if "suggestion" not in item:
        return
    what = f"The suggestion on {item['row']}"
    found = item["suggestion"]
    _keys(found, SUGGESTION_KEYS, what, code="suggestion")
    _need(isinstance(found["kind"], str) and found["kind"] in SUGGESTIONS, "suggestion", f"{what} must be one of {', '.join(SUGGESTIONS)}.")
    try:
        _text(found["text"], MAX_SUGGESTION, what, lines=True, empty=False)
    except Refused as err:
        raise Refused("suggestion", str(err)) from None


def _check_results(doc: dict[str, Any]) -> None:
    results = doc["results"]
    _need(isinstance(results, list) and results, "results", "The benchmark holds no results.")
    _need(len(results) <= MAX_RESULTS, "results", f"A benchmark holds at most {MAX_RESULTS} results.")
    rows: set[str] = set()
    for item in results:
        _keys(item, RESULT_KEYS, "A result", MORE_RESULT_KEYS)
        row = item["row"]
        _need(_match(ROW, row) and row.split(".", 1)[0] == doc["product"], "row", f"{_shown(row)} is not a row of {doc['product']}.")
        _need(row not in rows, "row", f"{row} appears twice.")
        rows.add(row)
        _need(item["observed"] in OBSERVED, "observed", f"{row} needs an outcome: {', '.join(OBSERVED)}.")
        _need(isinstance(item["guided"], bool) and isinstance(item["command_seen"], bool), "result", f"{row}: guided and command_seen are true or false.")
        _text(item["note"], MAX_NOTE, f"The note on {row}", lines=True)
        _check_suggestion(item)
        _need(item["shot"] is None or _match(SHOT_NAME, item["shot"]), "picture_name", f"{row} names a picture in a way this format does not know.")
    _need(any(item["observed"] != "skip" for item in results), "nothing_tested", "Every result is skipped, so there is nothing to send.")
    _need("scope" not in doc or doc["scope"]["rows"] >= len(results), "scope", "The scope counts fewer rows than the benchmark has results.")


def _check_shots(doc: dict[str, Any]) -> None:
    shots = doc["shots"]
    _need(isinstance(shots, list), "pictures", "The pictures must be a list.")
    _need(len(shots) <= MAX_SHOTS, "pictures", f"A benchmark holds at most {MAX_SHOTS} pictures.")
    used = [item["shot"] for item in doc["results"] if item["shot"] is not None]
    _need(len(used) == len(set(used)), "pictures", "Two results name the same picture.")
    names: set[str] = set()
    for shot in shots:
        _keys(shot, SHOT_KEYS, "A picture")
        name = shot["name"]
        _need(_match(SHOT_NAME, name), "picture_name", "A picture has a name this format does not know.")
        _need(name not in names, "pictures", f"The picture {name} appears twice.")
        names.add(name)
        _need(isinstance(shot["type"], str) and shot["type"] in TYPES, "picture_type", f"The picture {name} must be PNG, JPEG or WebP.")
        _need(name.endswith(TYPES[shot["type"]]), "picture_type", f"The name of the picture {name} does not fit its type.")
        picture(shot)
    _need(names == set(used), "pictures", "The pictures and the results that name them do not match.")


def check(doc: Any) -> dict[str, Any]:
    _keys(doc, KEYS, "The file", MORE_KEYS)
    _check_head(doc)
    _check_people(doc)
    check_scope(doc)
    _check_results(doc)
    _check_shots(doc)
    _need(len(dump(doc)) <= MAX_BYTES, "too_big", "The file is larger than 8 MB.")
    return doc


def check_rows(doc: dict[str, Any], known: Collection[str]) -> None:
    missing = [item["row"] for item in doc["results"] if item["row"] not in known]
    _need(not missing, "unknown_row", f"The parity data has no row {', '.join(missing[:3])}{' and more' if len(missing) > 3 else ''}.")


def shot_entry(row: str, data: bytes) -> dict[str, str]:
    kind = picture_type(data)
    _need(kind is not None, "picture_type", f"The picture on {row} is not a PNG, JPEG or WebP.")
    _need(len(data) <= MAX_SHOT_BYTES, "picture_size", f"The picture on {row} is larger than 1.5 MB.")
    return {"name": row.split(".", 1)[-1] + TYPES[kind][0], "type": kind, "sha256": hashlib.sha256(data).hexdigest(),
            "data": base64.b64encode(data).decode("ascii")}


def suggestion_of(value: Any) -> dict[str, str] | None:
    given = value if isinstance(value, dict) else {}
    text = plain(given.get("text"), MAX_SUGGESTION, lines=True)
    return {"kind": given.get("kind") or SUGGESTIONS[0], "text": text} if text else None


def _more(item: dict[str, Any]) -> dict[str, Any]:
    found = suggestion_of(item.get("suggestion"))
    return {"suggestion": found} if found else {}


def build(*, sid: str, product: str, version: str, parity_release: str, formbench_version: str, system: dict[str, str], started_at: str,
          finished_at: str, mode: str, agent: dict[str, str] | None, name: str, github: str | None, results: list[dict[str, Any]],
          pictures: dict[str, bytes] | None = None, scope: dict[str, Any] | None = None) -> dict[str, Any]:
    shots = {row: shot_entry(row, data) for row, data in (pictures or {}).items()}
    doc = {
        "format": FORMAT, "format_version": FORMAT_VERSION, "id": sid, "product": product, "version": version, "parity_release": parity_release,
        "formbench_version": formbench_version, "system": {key: system.get(key, "") for key in SYSTEM_KEYS}, "started_at": started_at,
        "finished_at": finished_at, "mode": mode, "agent": {key: (agent or {}).get(key, "") for key in AGENT_KEYS} if mode == "agent" else None,
        "tester": {"name": plain(name, MAX_NAME + 1), "github": plain(github, 80).lstrip("@") or None},
        "results": [{"row": item["row"], "observed": item["observed"], "guided": bool(item.get("guided")),
                     "command_seen": bool(item.get("command_seen")), "note": plain(item.get("note"), MAX_NOTE, lines=True),
                     "shot": shots[item["row"]]["name"] if item["row"] in shots else None, **_more(item)} for item in results],
        "shots": [shots[item["row"]] for item in results if item["row"] in shots],
        **({"scope": scope} if scope else {}),
    }
    return check(doc)
