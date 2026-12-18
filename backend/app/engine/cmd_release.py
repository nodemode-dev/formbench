import json
import re
import subprocess
from datetime import date
from pathlib import Path
from typing import Any

from app.core import config
from app.engine import settings
from app.engine.commands import CommandError, Ctx, command
from app.parity import release

OPS = ("grade", "source", "tested", "gap", "row-add", "row-retire", "probe", "field", "product", "section")
CHANGE_KEYS = {"op", "row", "lane", "to", "evidence", "sources", "reason", "path"}
TEXT_KEYS = ("row", "lane", "evidence", "reason", "path")
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
MAX_CHANGES = 500


@command("parity.release.status", "Show which parity release is loaded", mutates=False, tool="get_parity_release",
         when="Use to see the version, date, methodology and source of the parity data FormBench holds, and the newest release it has seen.")
def release_status(ctx: Ctx) -> dict:
    return release.status(ctx.db)


@command("parity.release.refresh", "Check formai.wiki for a newer parity release and load it", role="maintainer", scope="maintain",
         tool="refresh_parity_release", rate="30/hour",
         when="Use when the person wants the newest parity data; offline or a bad file keeps what is loaded and says why.")
def release_refresh(ctx: Ctx) -> dict:
    before = release.current(ctx.db)
    loaded = before.version if before is not None else None
    out = release.refresh(ctx.db)
    if out.get("version") != loaded and "error" not in out:
        ctx.emit("comparison", product="*", action="updated")
        ctx.emit("release", version=out.get("version"), previous=loaded)
    return out


def checkout_dir(ctx: Ctx) -> Path:
    value = str(settings.get(ctx.db, "parity_checkout") or "").strip()
    if not value:
        raise CommandError("Set parity_checkout in Settings to the folder of your formai-parity checkout first", 409)
    path = Path(value).expanduser().resolve()
    if not (path / ".git").exists() or not (path / "comparisons").is_dir():
        raise CommandError(f"{path} is not a formai-parity checkout (it needs .git and comparisons/)", 409)
    return path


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
        out.append(change)
    return out


def shell_quote(text: str) -> str:
    return re.sub(r'(["\\$`])', r"\\\1", text)


@command("parity.propose", "Write a formai-parity proposal into the owner's checkout on a new branch", {
    "comparison": {"type": "string", "required": True, "maxLength": 64, "description": "The comparison's product id, such as formlit"},
    "summary": {"type": "string", "required": True, "maxLength": 2000, "description": "What the proposal changes, in plain words"},
    "changes": {"type": "array", "required": True, "items": {"type": "object"},
                "description": "Changes in formai-parity's proposal shape: op (grade, source, tested, gap, row-add, row-retire, probe, field, product, section), row, lane, to, evidence, sources, reason, path"},
    "not_checked": {"type": "array", "items": {"type": "string"}, "description": "What was not checked, one sentence each"}},
    role="admin", scope="admin", tool="propose_parity_change",
    when="Use only when the owner has settled grade or source changes and wants them as a formai-parity proposal; it commits on a branch and never pushes.")
def parity_propose(ctx: Ctx, comparison: str, summary: str, changes: list, not_checked: list | None = None) -> dict:
    if not NAME.match(comparison):
        raise CommandError("comparison must be a product id such as formlit", 422)
    summary = " ".join(summary.split())
    if not summary:
        raise CommandError("summary must not be empty", 422)
    items = check_changes(changes)
    root = checkout_dir(ctx)
    if not (root / "comparisons" / f"{comparison}.json").is_file():
        raise CommandError(f"the checkout has no comparison {comparison}", 404)
    if need_git(root, "status", "--porcelain").strip():
        raise CommandError(f"{root} has uncommitted changes; commit or stash them first", 409)
    day = date.today().isoformat()
    branch = f"data/{comparison}-{day}"
    exists = git(root, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}").returncode == 0
    need_git(root, "checkout", branch) if exists else need_git(root, "checkout", "-b", branch)
    n = 1
    while (root / "proposals" / f"{comparison}-{day}-{n}.json").exists():
        n += 1
    pid = f"{comparison}-{day}-{n}"
    who = ctx.account.handle if ctx.account is not None else config.OWNER_HANDLE
    doc: dict[str, Any] = {"format": "formai-parity-proposal", "format_version": 1, "comparison": comparison, "id": pid, "date": day,
                           "who": who, "summary": summary}
    if not_checked:
        doc["not_checked"] = [" ".join(str(x).split()) for x in not_checked]
    doc["changes"] = items
    path = root / "proposals" / f"{pid}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    title = f"data({comparison}): {summary}"
    rel = path.relative_to(root).as_posix()
    done = git(root, "add", "--", rel)
    if done.returncode == 0:
        done = git(root, "commit", "-m", title[:200], "--", rel)
    if done.returncode != 0:
        git(root, "reset", "--quiet", "--", rel)
        path.unlink(missing_ok=True)
        raise CommandError(f"git could not commit the proposal: {(done.stderr or done.stdout).strip()[:500]}", 409)
    return {"path": str(path), "branch": branch, "next": f"cd {root} && formpr \"{shell_quote(title)}\""}
