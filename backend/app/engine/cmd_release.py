import json
import re
import shlex
import subprocess
from datetime import date
from pathlib import Path
from typing import Any

from app.core import config
from app.engine import settings
from app.engine.commands import CommandError, Ctx, command
from app.parity import release, versions
from app.testing import scope
from app.tickets import github

OPS = ("grade", "source", "tested", "gap", "row-add", "row-retire", "probe", "field", "product", "section", "row-sources", "row-note")
CHANGE_KEYS = {"op", "row", "lane", "to", "evidence", "sources", "reason", "support", "path"}
TEXT_KEYS = ("row", "lane", "evidence", "reason", "support", "path")
SUPPORT = ("run", "independent", "maker", "single")
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
MAX_CHANGES = 500
GRADES = ("full", "partial", "none", "untested")
SECTIONS = ("parity", "reference", "beyond")
FIELD_PATHS = ("status", "rivals_only", "baseline", "baseline_label", "baseline_note", "also_replaces", "rivals", "references", "lanes",
               "headline", "categories")
SOURCE_KINDS = ("vendor-docs", "release-notes", "source-code", "readme", "changelog", "repository", "official-site", "review", "press",
                "listing", "book", "guide", "standard", "own-test", "unknown")
SOURCE_ID = re.compile(r"^[a-z0-9][a-z0-9.-]*$")
BANNED = re.compile("[\u2013\u2014]|[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]")
CHECKOUT_MARKS = (".git", "comparisons", "tools/apply_proposal.py", "schema/comparison.schema.json")


@command("parity.release.status", "Show which parity release is loaded", mutates=False, tool="get_parity_release",
         when="Use to see the version, date, methodology and source of the parity data FormBench holds, and the newest release it has seen.")
def release_status(ctx: Ctx) -> dict:
    return release.status(ctx.db)


@command("parity.release.refresh", "Check formai.tools for a newer parity release and for the apps' current versions",
         role="maintainer", scope="maintain", own=True, tool="refresh_parity_release", rate="30/hour",
         when="Use when the person wants the newest parity data and which apps were graded at an older version; offline or a bad file "
              "keeps what is loaded and says why.")
def release_refresh(ctx: Ctx) -> dict:
    before = release.current(ctx.db)
    loaded = before.version if before is not None else None
    out = release.refresh(ctx.db)
    moved = out.get("version") != loaded and "error" not in out
    rel = release.current(ctx.db)
    known = (rel.family or {}).get("versions") if rel is not None else None
    if rel is not None:
        try:
            versions.refresh(rel)
            out["versions_read_at"] = rel.family["read_at"]
        except (github.GitHubError, ValueError) as err:
            out["versions_error"] = str(err)
    if moved or (rel is not None and (rel.family or {}).get("versions") != known):
        ctx.emit("comparison", product="*", action="updated")
    if moved:
        scope.renew_open(ctx.db)
        ctx.emit("release", version=out.get("version"), previous=loaded)
    return out


def require_owner(ctx: Ctx, what: str) -> None:
    if not config.LOCAL:
        raise CommandError(f"Only FormBench on the owner's own computer can {what}", 403)
    if ctx.operator:
        return
    if ctx.scopes is not None or ctx.account is None or ctx.account.handle != config.OWNER_HANDLE:
        raise CommandError(f"Only the owner can {what}", 403)


def valid_checkout(value: str) -> Path:
    path = Path(value).expanduser().resolve()
    missing = [m for m in CHECKOUT_MARKS if not (path / m).exists()]
    if missing:
        raise CommandError(f"{path} is not a formai-parity checkout (it has no {', '.join(missing)})", 409)
    return path


def checkout_dir(ctx: Ctx) -> Path:
    value = str(settings.get(ctx.db, "parity_checkout") or "").strip()
    if not value:
        raise CommandError("Set parity_checkout in Settings to the folder of your formai-parity checkout first", 409)
    return valid_checkout(value)


def git(path: Path, *args: str) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(["git", "-C", str(path), *args], capture_output=True, text=True, timeout=60, check=False)
    except (OSError, subprocess.TimeoutExpired) as err:
        raise CommandError(f"git could not run: {err}", 500) from None


def need_git(path: Path, *args: str) -> str:
    done = git(path, *args)
    if done.returncode != 0:
        raise CommandError(f"git {args[0]} failed: {(done.stderr or done.stdout).strip()[:500]}", 409)
    return done.stdout


def check_changes(changes: list[Any]) -> list[dict[str, Any]]:
    if not changes:
        raise CommandError("changes must list at least one change", 422)
    if len(changes) > MAX_CHANGES:
        raise CommandError(f"a proposal holds at most {MAX_CHANGES} changes", 422)
    out = []
    for i, change in enumerate(changes, 1):
        if not isinstance(change, dict):
            raise CommandError(f"change {i} is not an object", 422)
        if change.get("op") not in OPS:
            raise CommandError(f"change {i} needs op, one of {', '.join(OPS)}", 422)
        unknown = sorted(set(change) - CHANGE_KEYS)
        if unknown:
            raise CommandError(f"change {i} has unknown fields: {', '.join(unknown)}", 422)
        for key in TEXT_KEYS:
            if key in change and not isinstance(change[key], str):
                raise CommandError(f"change {i}: {key} must be text", 422)
        if "sources" in change and (not isinstance(change["sources"], list) or not all(isinstance(s, str) for s in change["sources"])):
            raise CommandError(f"change {i}: sources must be a list of source ids", 422)
        refused = rule_of(change)
        if refused:
            raise CommandError(f"change {i}: {refused}", 422)
        if banned(change):
            raise CommandError(f"change {i} holds an emoji or a dash of the banned kinds", 422)
        out.append(change)
    return out


def rule_of(change: dict[str, Any]) -> str:
    op, to = change["op"], change.get("to")
    if op == "grade" and (to not in GRADES or not change.get("row") or not change.get("lane") or not change.get("evidence")):
        return "a grade change needs row, lane, a grade in to (full, partial, none or untested) and evidence"
    if op == "grade" and to != "untested" and not change.get("sources"):
        return "a grade change needs at least one source"
    if change.get("support") is not None:
        if op != "grade" or to == "untested" or change["support"] not in SUPPORT:
            return f"support goes with a grade other than untested, and is one of {', '.join(SUPPORT)}"
        if change["support"] == "independent" and len(set(change["sources"])) < 2:
            return "support independent needs at least two sources"
    if op == "section" and (to not in SECTIONS or not change.get("row") or not change.get("reason")):
        return "a section change needs row, a section in to (parity, reference or beyond) and a reason"
    if op in ("row-sources", "row-note") and (not change.get("row") or not to or not isinstance(to, list if op == "row-sources" else str)):
        return f"{op} needs a row and {'a list of source ids' if op == 'row-sources' else 'the text of the note'} in to"
    if op == "field" and change.get("path") not in FIELD_PATHS:
        return f"field {change.get('path')!r} cannot be changed by a proposal"
    if op == "source":
        if not (isinstance(to, dict) and to.get("url") and to.get("date_read")):
            return "a source needs a url and a date_read"
        if not isinstance(to.get("id"), str) or not SOURCE_ID.match(to["id"]):
            return "a source needs an id of lower-case letters, digits, dots and hyphens"
        if to.get("kind") not in SOURCE_KINDS:
            return f"a source's kind must be one of {', '.join(SOURCE_KINDS)}"
    return ""


def banned(value: Any) -> bool:
    if isinstance(value, str):
        return BANNED.search(value) is not None
    if isinstance(value, dict):
        return any(banned(v) for v in value.values())
    if isinstance(value, list):
        return any(banned(v) for v in value)
    return False


@command("parity.propose", "Write a formai-parity proposal into the owner's checkout on a new branch", {
    "comparison": {"type": "string", "required": True, "maxLength": 64, "description": "The comparison's product id, such as formlit"},
    "summary": {"type": "string", "required": True, "maxLength": 2000, "description": "What the proposal changes, in plain words"},
    "changes": {"type": "array", "required": True, "items": {"type": "object"},
                "description": "Changes in formai-parity's proposal shape: op (grade, source, tested, gap, row-add, row-retire, probe, field, product, section, row-sources, row-note), row, lane, to, evidence, sources, support (run, independent, maker or single), reason, path"},
    "not_checked": {"type": "array", "items": {"type": "string"}, "description": "What was not checked, one sentence each"}},
    role="admin", scope="admin", tool="propose_parity_change",
    when="Use only when the owner has settled grade or source changes and wants them as a formai-parity proposal; it commits on a branch and never pushes.")
def parity_propose(ctx: Ctx, comparison: str, summary: str, changes: list, not_checked: list | None = None) -> dict:
    require_owner(ctx, "write formai-parity proposals")
    if not NAME.match(comparison):
        raise CommandError("comparison must be a product id such as formlit", 422)
    summary = " ".join(summary.split())
    if not summary:
        raise CommandError("summary must not be empty", 422)
    notes = [" ".join(str(x).split()) for x in not_checked or []]
    if banned(summary) or banned(notes):
        raise CommandError("the summary or not_checked holds an emoji or a dash of the banned kinds", 422)
    items = check_changes(changes)
    root = checkout_dir(ctx)
    if need_git(root, "status", "--porcelain").strip():
        raise CommandError(f"{root} has uncommitted changes; commit or stash them first", 409)
    base = base_of(root)
    if git(root, "cat-file", "-e", f"{base}:comparisons/{comparison}.json").returncode != 0:
        raise CommandError(f"the checkout's {base.rsplit('/', 1)[-1]} has no comparison {comparison}", 404)
    previous = head_of(root)
    day = date.today().isoformat()
    branch = f"data/{comparison}-{day}"
    exists = git(root, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}").returncode == 0
    created = False
    try:
        if exists:
            need_git(root, "checkout", "--quiet", branch)
        else:
            need_git(root, "checkout", "--quiet", "--no-track", "-b", branch, base)
            created = True
        path, title = write_proposal(ctx, root, comparison, day, summary, notes, items)
    except CommandError:
        git(root, "checkout", "--quiet", previous)
        if created:
            git(root, "branch", "-D", branch)
        raise
    back = git(root, "checkout", "--quiet", previous).returncode == 0
    out = {"path": str(path), "branch": branch,
           "next": f"cd {shlex.quote(str(root))} && git checkout {shlex.quote(branch)} && formpr {shlex.quote(title)}"}
    if not back:
        out["note"] = f"The proposal is committed on {branch}, which is still checked out; {previous} could not be checked out again."
    return out


def base_of(root: Path) -> str:
    for ref in ("refs/heads/main", "refs/remotes/origin/main"):
        if git(root, "rev-parse", "--verify", "--quiet", ref).returncode == 0:
            return ref
    raise CommandError(f"{root} has neither main nor origin/main to branch from", 409)


def head_of(root: Path) -> str:
    done = git(root, "symbolic-ref", "--quiet", "--short", "HEAD")
    if done.returncode == 0 and done.stdout.strip():
        return done.stdout.strip()
    return need_git(root, "rev-parse", "--verify", "HEAD").strip()


def write_proposal(ctx: Ctx, root: Path, comparison: str, day: str, summary: str, notes: list[str], items: list[dict]) -> tuple[Path, str]:
    n = 1
    while (root / "proposals" / f"{comparison}-{day}-{n}.json").exists():
        n += 1
    pid = f"{comparison}-{day}-{n}"
    who = ctx.account.handle if ctx.account is not None else config.OWNER_HANDLE
    doc: dict[str, Any] = {"format": "formai-parity-proposal", "format_version": 1, "comparison": comparison, "id": pid, "date": day,
                           "who": who, "summary": summary}
    if notes:
        doc["not_checked"] = notes
    doc["changes"] = items
    path = root / "proposals" / f"{pid}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    title = f"data({comparison}): {summary}"
    rel = path.relative_to(root).as_posix()
    done = git(root, "add", "--", rel)
    if done.returncode == 0:
        done = git(root, "commit", "--quiet", "-m", title[:200], "--", rel)
    if done.returncode != 0:
        git(root, "reset", "--quiet", "--", rel)
        path.unlink(missing_ok=True)
        raise CommandError(f"git could not commit the proposal: {(done.stderr or done.stdout).strip()[:500]}", 409)
    return path, title
