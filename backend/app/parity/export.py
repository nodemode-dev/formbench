import json
import os
import re
import secrets
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from app.parity import pages, tracker

_DECODER = json.JSONDecoder()
_DATA_SCRIPT = re.compile(r"<script\b[^>]*\bid=\"data\"[^>]*type=\"application/json\"[^>]*>")
_LINE_VARS = ("PAGES", "SCORES")


@dataclass
class Literal:
    start: int
    end: int
    value: Any
    style: dict[str, Any]


@dataclass
class PageReport:
    product: str
    legacy_id: str
    changed_cells: int = 0
    rewritten: bool = False
    skipped: str = ""
    extra_rows: int = 0


@dataclass
class Result:
    html: str
    pages: list[PageReport] = field(default_factory=list)

    @property
    def changed(self) -> int:
        return sum(p.changed_cells for p in self.pages if p.rewritten)


def _styles() -> list[dict[str, Any]]:
    out = []
    for compact in (False, True):
        for ascii_only in (True, False):
            for slash in (False, True):
                out.append({"compact": compact, "ascii": ascii_only, "slash": slash})
    return out


def _dump(value: Any, style: dict[str, Any]) -> str:
    text = json.dumps(value, ensure_ascii=style["ascii"], separators=(",", ":") if style["compact"] else None)
    return text.replace("</", "<\\/") if style["slash"] or "</" in text else text


def _literal(text: str, at: int) -> Literal | None:
    try:
        value, end = _DECODER.raw_decode(text, at)
    except ValueError:
        return None
    raw = text[at:end]
    style = next((s for s in _styles() if _dump(value, s) == raw), {"compact": True, "ascii": False, "slash": True})
    return Literal(at, end, value, style)


def _find(html: str, legacy_id: str) -> tuple[Literal | None, str]:
    if legacy_id in ("cut", "surface"):
        m = re.search(r"var ROWS\s*=\s*", html)
        found = _literal(html, m.end()) if m else None
        return (found, "") if found is not None else (None, "its rows are a JavaScript literal, not JSON")
    m = re.search(r"var D\s*=\s*", html)
    if m:
        found = _literal(html, m.end())
        if found is not None:
            return found, ""
    s = _DATA_SCRIPT.search(html)
    if s:
        found = _literal(html, s.end())
        if found is not None:
            return found, ""
    return None, "no JSON data found in the page"


def _row_cells(legacy_id: str, value: Any) -> list[dict[str, Any]]:
    if legacy_id in ("cut", "surface"):
        return list(value) if isinstance(value, list) else []
    rows = list(value.get("rows", [])) if isinstance(value, dict) else []
    if legacy_id not in pages.ADAPTERS:
        rows += list(value.get("beyond") or [])
    return rows


def _set_cell(row: dict[str, Any], key: str, grade: str, evidence: str) -> None:
    cell = row.get(key)
    if isinstance(cell, list):
        if cell:
            cell[0] = grade
        else:
            cell.append(grade)
        if len(cell) > 1:
            cell[1] = evidence
        else:
            cell.append(evidence)
    else:
        row[key] = [grade, evidence]


def _line(lines: list[str], name: str) -> int:
    for i, line in enumerate(lines):
        if line.lstrip().startswith(f"var {name} = "):
            return i
    raise ValueError(f"the template has no {name} line")


def _score_entry(entry: dict[str, Any], rows: list[dict[str, Any]], comparison: dict[str, Any], lane_score) -> dict[str, Any]:
    keys = {pages.canon_key(lane["name"]): lane["key"] for lane in comparison["lanes"]}
    out = dict(entry)
    out_rows = []
    for row in entry.get("rows", []):
        key = keys.get(pages.canon_key(row.get("name", "")))
        if key is None:
            out_rows.append(row)
            continue
        s = lane_score(rows, key)
        out_rows.append({**row, "pts": s["pts"], "n": s["n"], "full": s["full"], "partial": s["partial"], "none": s["none"],
                         **({"segs": s["n"]} if "segs" in row else {})})
    out["rows"] = out_rows
    return out


def build(template: tracker.Tracker, comparisons: dict[str, dict[str, Any]], lane_score) -> Result:
    text = template.path.read_text(encoding="utf-8")
    lines = text.split("\n")
    page_line, score_line = _line(lines, "PAGES"), _line(lines, "SCORES")
    page_raw = lines[page_line]
    page_lead = page_raw[:page_raw.index("var PAGES = ") + len("var PAGES = ")]
    score_raw = lines[score_line]
    score_lead = score_raw[:score_raw.index("var SCORES = ") + len("var SCORES = ")]
    all_pages = json.loads(page_raw[len(page_lead):].rstrip().rstrip(";"))
    all_scores = json.loads(score_raw[len(score_lead):].rstrip().rstrip(";"))
    result = Result(html=text)
    touched = False
    for legacy_id in sorted(template.pages):
        pid = tracker.LEGACY_TO_ID.get(legacy_id, legacy_id)
        comp = comparisons.get(pid)
        report = PageReport(product=pid, legacy_id=legacy_id)
        result.pages.append(report)
        if comp is None:
            report.skipped = "FormBench has no comparison for it"
            continue
        html = all_pages[legacy_id]
        scores = template.scores.get(legacy_id, {})
        page = pages.adapt(legacy_id, pid, comp["lanes"][0]["name"] if comp["lanes"] else pid, html, scores)
        ours = {r["position"]: r for r in comp["rows"]}
        report.extra_rows = sum(1 for pos in ours if pos > len(page.rows))
        literal, why = _find(html, legacy_id)
        cells = _row_cells(legacy_id, literal.value) if literal is not None else []
        if literal is not None and len(cells) != len(page.rows):
            literal, why = None, f"the page has {len(cells)} rows where the import read {len(page.rows)}"
        changes = []
        for i, theirs in enumerate(page.rows, 1):
            mine = ours.get(i)
            if mine is None:
                continue
            for key, cell in (mine.get("grades") or {}).items():
                was = theirs["grades"].get(key)
                if was is None:
                    continue
                if cell.get("grade") != was.get("grade") or cell.get("evidence", "") != was.get("evidence", ""):
                    changes.append((i - 1, key, cell.get("grade", "none"), cell.get("evidence", "")))
        report.changed_cells = len(changes)
        if not changes:
            continue
        if literal is None:
            report.skipped = why
            continue
        for index, key, grade, evidence in changes:
            _set_cell(cells[index], key, grade, evidence)
        all_pages[legacy_id] = html[:literal.start] + _dump(literal.value, literal.style) + html[literal.end:]
        if legacy_id in all_scores:
            all_scores[legacy_id] = _score_entry(all_scores[legacy_id], comp["rows"], comp, lane_score)
        report.rewritten = True
        touched = True
    if touched:
        lines[page_line] = page_lead + json.dumps(all_pages).replace("<", "\\u003c") + ";"
        lines[score_line] = score_lead + json.dumps(all_scores) + ";"
        result.html = "\n".join(lines)
    return result


_CREATE = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)


def _inside(path: Path, folder: Path | None) -> bool:
    return folder is None or path.resolve().is_relative_to(folder.resolve())


def _create(path: Path, data: bytes, folder: Path | None) -> None:
    fd = os.open(path, _CREATE, 0o644)
    made = os.fstat(fd)
    try:
        if not _inside(path, folder) or not os.path.samestat(made, os.stat(path, follow_symlinks=False)):
            raise PermissionError(f"{path} moved outside {folder} while it was written")
        with os.fdopen(fd, "wb") as handle:
            fd = -1
            handle.write(data)
    except BaseException:
        if fd != -1:
            os.close(fd)
        try:
            if os.path.samestat(made, os.stat(path, follow_symlinks=False)):
                path.unlink()
        except OSError:
            pass
        raise


def write(result: Result, path: Path, overwrite: bool = False, inside: Path | None = None) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    if not _inside(path.parent, inside):
        raise PermissionError(f"{path} is outside {inside}")
    data = result.html.encode("utf-8")
    if not overwrite:
        _create(path, data, inside)
        return path
    temp = path.with_name(f".{path.name}.{os.getpid()}.{secrets.token_hex(4)}.tmp")
    try:
        _create(temp, data, inside)
        if not _inside(path.parent, inside):
            raise PermissionError(f"{path} is outside {inside}")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
    return path
