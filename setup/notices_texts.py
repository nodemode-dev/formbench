import os
import re
from typing import List, Optional, Tuple

TEXTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "licence_texts")
SOURCE = "SOURCE.txt"
FIELD = re.compile(r"^(Repository|Ref|Standard text): (.+)$")


def folder(kind: str, name: str, version: str) -> Optional[str]:
    path = os.path.join(TEXTS, kind, f"{name}-{version}")
    return path if os.path.isfile(os.path.join(path, SOURCE)) else None


def files(path: str) -> List[Tuple[str, str]]:
    picked = []
    for base in sorted(os.listdir(path)):
        if base != SOURCE and os.path.isfile(os.path.join(path, base)):
            with open(os.path.join(path, base), encoding="utf-8", errors="replace") as handle:
                picked.append((base, handle.read()))
    return picked


def _fields(path: str) -> Tuple[str, dict]:
    with open(os.path.join(path, SOURCE), encoding="utf-8") as handle:
        lines = handle.read().splitlines()
    found: dict = {}
    for line in lines:
        match = FIELD.match(line)
        if match:
            found[match.group(1)] = [*found.get(match.group(1), []), match.group(2).strip()]
    return (lines[0] if lines else ""), found


def note(path: str, kind: str) -> str:
    first, fields = _fields(path)
    where = os.path.relpath(os.path.join(path, SOURCE), os.path.dirname(TEXTS)).replace(os.sep, "/")
    lead = f"The published {'crate' if kind == 'crate' else 'package'} carries no licence file; "
    if first.startswith("reconstructed"):
        spdx = fields.get("Standard text", ["the SPDX licence list"])[0]
        return (f"{lead}no licence file exists upstream either, so the text below is reconstructed from the SPDX "
                f"licence text ({spdx}); setup/{where} names each file's source.")
    repo = fields.get("Repository", ["its repository"])[0]
    ref = " and ".join(fields.get("Ref", ["the published commit"]))
    return (f"{lead}the texts below are the upstream licence files from {repo} at {ref}; "
            f"setup/{where} names each file's source.")
