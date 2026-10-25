import json
import re
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.core import config

LEGACY_TO_ID = {
    "portal": "formai", "vis": "formvis", "lit": "formlit", "design": "formdesign", "pdf": "formpdf", "path": "formpath",
    "vfx": "formvfx", "encoder": "formencoder", "surface": "formsurface", "cut": "formcut", "wav": "formwav", "md": "formmd",
    "dam": "formdam", "deck": "formslide", "hub": "formhub", "ref": "formref", "sculptor": "formsculpt", "web": "formweb",
    "format": "format", "mcp": "formmcp", "skills": "formskills", "txt": "formtxt", "cel": "formcel",
    "compiler": "formcompiler", "ranker": "formranker", "tray": "formtray",
}
ID_TO_LEGACY = {v: k for k, v in LEGACY_TO_ID.items()}
GROUP_IDS = {"Adobe alts": "adobe", "Other alts": "other", "Family tools": "tools", "Active development": "active"}
GROUP_LABELS = {v: k for k, v in GROUP_IDS.items()}
GROUP_ORDER = ("adobe", "other", "tools", "active")
REVISION = "v3.1"
_REVISION = re.compile(r"-(v\d+(?:\.\d+)+)(?:-[\w.-]+)?\.html$")

_VARS = re.compile(r"^\s*var (PAGES|META|SCORES) = ", re.M)
_CM = re.compile(r"var CM = (\[\[.*?\]\])\s*,")
_JSON = json.JSONDecoder()


@dataclass
class Tracker:
    path: Path
    pages: dict[str, str] = field(default_factory=dict)
    meta: list[dict[str, Any]] = field(default_factory=list)
    scores: dict[str, Any] = field(default_factory=dict)
    commits: list[list[Any]] = field(default_factory=list)
    revision: str = REVISION

    def items(self) -> list[dict[str, Any]]:
        out = []
        for group in self.meta:
            for item in group["items"]:
                out.append({**item, "group": GROUP_IDS.get(group["group"], "active"), "group_label": group["group"]})
        return out

    def page(self, product_id: str) -> str | None:
        legacy = ID_TO_LEGACY.get(product_id)
        return self.pages.get(legacy) if legacy else None


def read(path: Path) -> Tracker:
    text = path.read_text(encoding="utf-8")
    found: dict[str, Any] = {}
    for m in _VARS.finditer(text):
        found[m.group(1)], _ = _JSON.raw_decode(text, m.end())
    missing = [name for name in ("PAGES", "META", "SCORES") if name not in found]
    if missing:
        raise ValueError(f"{path.name} is not a parity tracker: {', '.join(missing)} not found")
    cm = _CM.search(text)
    named = _REVISION.search(path.name)
    return Tracker(path=path, pages=found["PAGES"], meta=found["META"], scores=found["SCORES"],
                   commits=json.loads(cm.group(1)) if cm else [], revision=named.group(1) if named else REVISION)


_lock = threading.Lock()
_cache: dict[str, tuple[tuple[int, int], Tracker]] = {}


def load(path: Path | str | None = None) -> Tracker:
    target = Path(path) if path else config.LEGACY_TRACKER
    if not target.is_file():
        raise FileNotFoundError(f"parity tracker not found at {target}")
    stat = target.stat()
    stamp = (stat.st_mtime_ns, stat.st_size)
    key = str(target.resolve())
    with _lock:
        hit = _cache.get(key)
        if hit is not None and hit[0] == stamp:
            return hit[1]
        tracker = read(target)
        _cache[key] = (stamp, tracker)
        return tracker
