import json
import os
import re
import socket
import sys
import threading
import time
from pathlib import Path
from typing import Any

from app.core import config
from app.dock import agent_lookup, terminal

SERVER = "formbench"
SKILL = "formbench-test"
CLAUDE_FILE = "formbench-mcp.json"
KINDS = ("claude", "codex", "opencode", "grok", "cursor", "antigravity", "ollama")
OLLAMA = ("127.0.0.1", 11434)
OLLAMA_NOTE = "Ollama talks to a model on this computer. It answers in its tab and cannot use FormBench's tools."
OLLAMA_SERVER = "An Ollama server answers on this computer, but its command line was not found. "
ASK = {"codex": ("login", "status"), "cursor": ("status",)}
KEYS = {"claude": ("ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"), "codex": ("OPENAI_API_KEY", "CODEX_API_KEY"), "cursor": ("CURSOR_API_KEY",)}
NOTE = ("You are running in the agent dock of FormBench, the app that tests and grades the Form apps, on the person's computer. "
        "Use the formbench MCP server's tools; the formbench-test skill in this folder says how to run a benchmark. "
        "Every change waits for the person's answer in the FormBench window. Never submit or review a benchmark: only the person does that.")
PASTE = ("\x1b[200~", "\x1b[201~")
KEEP_SECONDS = 60.0
START_SECONDS = 60
TOOL_SECONDS = 180
MAX_PROMPT = 4000
_ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
_lock = threading.Lock()
_kept: dict[str, Any] = {"at": 0.0, "value": None}

agent_lookup.register("opencode", "OpenCode", ("opencode",), setting="opencodeBin", install="curl -fsSL https://opencode.ai/install | bash",
                      install_windows="npm install -g opencode-ai", home=(".opencode/bin",), windows=("home:.opencode/bin", "roaming:npm"))
agent_lookup.register("ollama", "Ollama", ("ollama",), setting="ollamaBin", install="curl -fsSL https://ollama.com/install.sh | sh",
                      install_windows="irm https://ollama.com/install.ps1 | iex", windows=("local:Programs/Ollama",),
                      mac_files=("Ollama.app/Contents/Resources/ollama",))
agent_lookup.PROGRAMS["grok"]["title"] = "Grok Build"


def override(kind: str) -> tuple[str, ...]:
    return (f"FB_{kind.upper()}_BIN",)


def child_env(path: str | None = None) -> dict[str, str]:
    front = [] if os.name == "nt" or getattr(sys, "frozen", False) else [str(config.REPO_DIR)]
    return agent_lookup.child_env(path, base=terminal.base_env(), front=front)


def located(kind: str, fresh: bool = False) -> agent_lookup.Found:
    found = agent_lookup.find(kind, override_vars=override(kind), fresh=fresh)
    return agent_lookup.check(found, child_env(found.path), fresh=fresh)


def usable(kind: str) -> agent_lookup.Found:
    found = located(kind)
    if found.state != "runs":
        found = located(kind, fresh=True)
    if found.state != "runs" or not found.path:
        raise terminal.TerminalError(agent_lookup.sentence(found, agent_lookup.install(kind)))
    return found


def quiet() -> dict[str, Any]:
    return {"creationflags": getattr(agent_lookup.subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}


def _ollama_answers() -> bool:
    try:
        with socket.create_connection(OLLAMA, timeout=0.5):
            return True
    except OSError:
        return False


def note(kind: str, found: agent_lookup.Found) -> str:
    if found.state == "broken":
        return agent_lookup.sentence(found)
    if kind != "ollama":
        return ""
    if found.state == "runs":
        return OLLAMA_NOTE
    return OLLAMA_SERVER + OLLAMA_NOTE if _ollama_answers() else ""


def _signed_in(kind: str, path: str) -> bool | None:
    if any(os.environ.get(key) for key in KEYS.get(kind, ())):
        return True
    words = ("auth", "status") if kind == "claude" else ASK.get(kind)
    if not words:
        return None
    try:
        said = _ANSI.sub("", agent_lookup.run([path, *words], child_env(path), 10).stdout or "")
    except (OSError, ValueError, agent_lookup.subprocess.SubprocessError):
        return None
    if kind == "claude":
        try:
            data = json.loads(said)
        except ValueError:
            return None
        return bool(data["loggedIn"]) if isinstance(data, dict) and "loggedIn" in data else None
    text = said.lower()
    if "not logged in" in text or "not signed in" in text:
        return False
    return True if "logged in" in text or "signed in" in text else None


def report() -> dict[str, dict]:
    with _lock:
        if _kept["value"] is not None and time.monotonic() - _kept["at"] < KEEP_SECONDS:
            return _kept["value"]
        out = {}
        for kind in KINDS:
            found = located(kind)
            runs = found.state == "runs"
            out[kind] = {"installed": runs, "version": found.version, "install": agent_lookup.install(kind),
                         "signedIn": _signed_in(kind, found.path) if runs and found.path else None,
                         "note": note(kind, found)}
        _kept.update(value=out, at=time.monotonic())
        return out


def forget() -> None:
    agent_lookup.forget()
    with _lock:
        _kept["value"] = None


def server_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k.startswith(("FB_", "FR_")) and not terminal.private(k)}
    return env | {"FB_DATA_DIR": str(config.DATA_DIR), "FB_ENV": config.ENV, "FB_BASE_PATH": config.BASE_PATH or "/"}


def server_command() -> list[str]:
    return [sys.executable, "mcp"] if getattr(sys, "frozen", False) else [sys.executable, str(config.BACKEND_DIR / "desktop_engine.py"), "mcp"]


def skill_file() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", "")) / "agent-skill" / "SKILL.md"
    return config.REPO_DIR / ".claude" / "skills" / SKILL / "SKILL.md"


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    part = path.with_name(f"{path.name}.part-{os.getpid()}-{threading.get_ident()}")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as handle:
        handle.write(text)
    os.replace(part, path)


def _merge(path: Path, table: str, entry: dict, head: dict | None = None) -> None:
    try:
        held = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    except (OSError, ValueError):
        held = None
    if not isinstance(held, dict) or not isinstance(held.get(table, {}), dict):
        raise terminal.TerminalError(f"{path} is not a settings file FormBench can read, so it was left alone. Move it away, then try again.")
    _write(path, json.dumps({**(head or {}), **held, table: {**held.get(table, {}), SERVER: entry}}, indent=2) + "\n")


def folder(kind: str) -> Path:
    home = config.DATA_DIR / "agent-dock" / kind
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        skill = skill_file().read_text(encoding="utf-8")
    except OSError:
        skill = ""
    if skill:
        _write(home / ".claude" / "skills" / SKILL / "SKILL.md", skill)
        _write(home / ".agents" / "skills" / SKILL / "SKILL.md", skill)
    if kind not in ("claude", "ollama"):
        _write(home / "AGENTS.md", f"# FormBench\n\n{NOTE}\n\nThe skill is `.agents/skills/{SKILL}/SKILL.md`. Read it before you start.\n")
    return home


def connect(kind: str, home: Path) -> None:
    program, *args = server_command()
    env = server_env()
    if kind == "opencode":
        _merge(home / "opencode.json", "mcp", {"type": "local", "command": [program, *args], "environment": env, "enabled": True, "timeout": TOOL_SECONDS * 1000},
               {"$schema": "https://opencode.ai/config.json"})
        return
    places = {"claude": CLAUDE_FILE, "grok": ".mcp.json", "cursor": ".cursor/mcp.json", "antigravity": ".agents/mcp_config.json"}
    if kind in places:
        _merge(home / places[kind], "mcpServers", {"command": program, "args": args, "env": env})


def _toml(value: str) -> str:
    return f"'{value}'" if "'" not in value and "\n" not in value else json.dumps(value)


def argv(kind: str, path: str, prompt: str | None = None, resume: str | None = None) -> list[str]:
    if kind == "claude":
        words = [path, "--mcp-config", CLAUDE_FILE, "--allowedTools", f"mcp__{SERVER}", "--append-system-prompt", NOTE]
        return words + (["--resume", resume] if resume else []) + (["--", prompt] if prompt else [])
    if kind == "codex":
        program, *args = server_command()
        base = f"mcp_servers.{SERVER}"
        words = [path]
        for key, value in (("command", _toml(program)), ("args", "[" + ",".join(_toml(a) for a in args) + "]"),
                           ("env_vars", "[" + ",".join(_toml(name) for name in sorted(server_env())) + "]"),
                           ("startup_timeout_sec", str(START_SECONDS)), ("tool_timeout_sec", str(TOOL_SECONDS))):
            words += ["-c", f"{base}.{key}={value}"]
        return words
    return [path]


def start_words(words: list[str]) -> list[str]:
    try:
        return agent_lookup.start_argv(words)
    except agent_lookup.CommandLineRefused as exc:
        raise terminal.TerminalError(str(exc)) from None


def open_ollama(path: str, cols: int, rows: int) -> terminal.Session:
    env = child_env(path)
    try:
        listed = (agent_lookup.run([path, "list"], env, 15).stdout or "").splitlines()[1:]
    except (OSError, ValueError, agent_lookup.subprocess.SubprocessError):
        listed = []
    models = [line.split()[0] for line in listed if line.strip()]
    words = [path, "run", models[0]] if models else [path, "list"]
    first = "" if models else "Ollama has no model yet. Open a shell here and run, for example: ollama pull llama3.2\r\n"
    return terminal.open_session("Ollama", start_words(words), env, str(folder("ollama")), "ollama", cols, rows, first)


def open_agent(kind: str, cols: int, rows: int, prompt: str | None = None, resume: str | None = None) -> terminal.Session:
    text = " ".join((prompt or "").split())[:MAX_PROMPT] or None
    held = terminal.running(kind)
    if held is not None and text and not resume and kind == "claude":
        terminal.write(held, PASTE[0] + text + PASTE[1] + "\r")
        return held
    found = usable(kind)
    path = str(found.path)
    if kind == "ollama":
        return open_ollama(path, cols, rows)
    home = folder(kind)
    connect(kind, home)
    title = f"{found.title} (from Chat)" if resume else found.title
    return terminal.open_session(title, start_words(argv(kind, path, text, resume)), child_env(path) | server_env(), str(home), kind, cols, rows)


def _forget_after(session: terminal.Session) -> None:
    while session.alive:
        time.sleep(0.5)
    forget()


def install_tab(kind: str, cols: int, rows: int) -> terminal.Session:
    name = agent_lookup.PROGRAMS[kind]["title"]
    title = f"Install {name}"
    held = next((s for s in list(terminal.SESSIONS.values()) if s.title == title and s.alive), None)
    if held is not None:
        return held
    words = agent_lookup.install_argv(kind, terminal.base_env())
    if not words:
        raise terminal.TerminalError(f"FormBench has no install command for {name} on this computer.")
    shown = f"\x1b[1m$ {agent_lookup.install(kind)}\x1b[0m\r\n"
    session = terminal.open_session(title, words, agent_lookup.shell_env(terminal.base_env()), str(Path.home()), "shell", cols, rows, shown)
    threading.Thread(target=_forget_after, args=(session,), name=f"install-{session.id}", daemon=True).start()
    return session
