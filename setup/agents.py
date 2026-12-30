import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parent.parent
SKILLS = ROOT / ".claude" / "skills"
MIRROR = ROOT / ".agents" / "skills"
MANIFEST = ROOT / "agents" / "manifest.json"
DOCK_MODULE = ROOT / "frontend" / "src" / "dock"
LOOKUP = ROOT / "backend" / "app" / "dock" / "agent_lookup.py"
LOOKUP_HASHES = {"1.2.2": "013a457521ebbaae572ee2716ff5270b0eb183e42c8b12711d1b1ad39d4a0e5f"}
DOCK = {"present": True, "positions": ["bottom", "right"], "tabs": ["chat", "shell", "claude", "codex", "opencode", "grok", "cursor", "antigravity", "ollama"]}


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest() -> dict:
    sys.path.insert(0, str(ROOT / "backend"))
    with tempfile.TemporaryDirectory(prefix="formbench-agents-") as scratch:
        os.environ["FB_DATA_DIR"] = scratch
        os.environ.setdefault("FB_ENV", "desktop")
        from app import mcp_server
        from app.core import agent_keys
        from app.engine import commands, discovery

        discovery.load_commands()
        view = mcp_server.View(commands=commands.catalogue(), role=agent_keys.AGENT_ROLE, scopes=agent_keys.AGENT_SCOPES, signed_in=True,
                               hidden=agent_keys.OWNER_ONLY)
        tools = mcp_server.to_tools(view)
    return {
        "format": "form-agent-manifest", "version": 1, "app": "formbench",
        "mcp": {
            "tools": [t.name for t in tools],
            "read_only": [t.name for t in tools if t.annotations.read_only_hint],
            "approval_gated": [t.name for t in tools if not t.annotations.read_only_hint],
            "transports": ["stdio"],
            "launch": {"binary": "formbench-engine", "args": ["run", "mcp"]},
        },
        "skills": [{"name": p.parent.name, "sub_skills": []} for p in sorted(SKILLS.glob("*/SKILL.md"))],
        "dock": DOCK,
        "extensions": None,
    }


def dock_problems() -> list[str]:
    held = json.loads((DOCK_MODULE / "MANIFEST.json").read_text(encoding="utf-8"))["files"]
    found = {p.name for p in DOCK_MODULE.iterdir()} - {"MANIFEST.json"}
    odd = (found ^ set(held)) | {name for name in found & set(held) if sha(DOCK_MODULE / name) != held[name]}
    out = [f"frontend/src/dock/{name}: not as the shared dock module's MANIFEST.json has it (it changes only as a whole new version)" for name in sorted(odd)]
    version = re.search(r'^VERSION = "([^"]+)"$', LOOKUP.read_text(encoding="utf-8"), re.M)
    if version is None or LOOKUP_HASHES.get(version.group(1)) != sha(LOOKUP):
        out.append("backend/app/dock/agent_lookup.py: not the shared finder as recorded for its version (it changes only as a whole new version)")
    return out


def skill_problems() -> list[str]:
    out = []
    for path in sorted(SKILLS.glob("*/SKILL.md")):
        text = path.read_text(encoding="utf-8")
        name = re.search(r"^name: (\S+)$", text, re.M)
        said = re.search(r"^description: (.+)$", text, re.M)
        if name is None or name.group(1) != path.parent.name or said is None or len(said.group(1)) > 1024:
            out.append(f"{path.relative_to(ROOT)}: needs its folder's name and a description of at most 1024 characters")
    return out


def wanted() -> dict[Path, bytes]:
    files = {MANIFEST: (json.dumps(manifest(), indent=2, ensure_ascii=False) + "\n").encode()}
    for path in sorted(SKILLS.rglob("*")):
        if path.is_file():
            files[MIRROR / path.relative_to(SKILLS)] = path.read_bytes()
    return files


def sync(check: bool) -> int:
    problems = dock_problems() + skill_problems()
    files = wanted()
    stale = [p for p in MIRROR.rglob("*") if p.is_file() and p not in files] if MIRROR.is_dir() else []
    drifted = [p for p, data in files.items() if not p.is_file() or p.read_bytes() != data]
    if check:
        problems += [f"{p.relative_to(ROOT)}: out of date, run ./formbench agents sync" for p in drifted + stale]
    else:
        for path in drifted:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(files[path])
        for path in stale:
            path.unlink()
        for folder in sorted((p for p in MIRROR.rglob("*") if p.is_dir()), reverse=True):
            if not any(folder.iterdir()):
                shutil.rmtree(folder)
    print("\n".join(problems) or f"agents: {len(files)} files in step")
    return 1 if problems else 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="./formbench agents", description="What FormBench offers agents: agents/manifest.json and the .agents/skills mirror")
    parser.add_argument("what", nargs="?", default="sync", choices=["sync"])
    parser.add_argument("--check", action="store_true", help="change nothing and fail when something is out of date")
    args = parser.parse_args()
    return sync(args.check)


if __name__ == "__main__":
    raise SystemExit(main())
