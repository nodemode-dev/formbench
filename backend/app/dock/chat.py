import asyncio
import json
import subprocess
import threading
import time
from pathlib import Path
from typing import Any

from app.core import lifecycle
from app.dock import agent_lookup, programs, terminal

MODES = {"ask": "manual", "auto-edits": "acceptEdits", "plan": "plan"}
PERMISSION_SECONDS = 600
LOG_KEEP = 3000
QUEUE_MAX = 4000
MAX_TEXT = 100_000
NOTE = programs.NOTE + " You are answering in the Chat tab: keep answers short, and ask questions in your reply."


class Agent:
    def __init__(self) -> None:
        self.proc: subprocess.Popen | None = None
        self.gen = 0
        self.mode = "ask"
        self.session: str | None = None
        self.state = "idle"
        self.log: list[dict] = []
        self.subscribers: set[asyncio.Queue] = set()
        self.starting = threading.Lock()
        self.waiting: dict[str, dict] = {}
        self.streamed: set[str] = set()
        self.message = ""
        self.errors: list[str] = []

    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def describe(self) -> dict:
        return {"running": self.running(), "state": self.state, "mode": self.mode, "session": self.session}


AGENT = Agent()


def _take(event: dict) -> None:
    if event["type"] == "reset":
        AGENT.log.clear()
    elif event["type"] != "state":
        AGENT.log.append(event)
        del AGENT.log[:-LOG_KEEP]
    for queue in list(AGENT.subscribers):
        if queue.qsize() < QUEUE_MAX:
            queue.put_nowait(event)


def publish(event: dict) -> None:
    terminal.in_loop(_take, event)


def set_state(state: str) -> None:
    AGENT.state = state
    publish({"type": "state", **AGENT.describe()})


def _write(message: dict) -> bool:
    proc = AGENT.proc
    if proc is None or proc.poll() is not None or proc.stdin is None or proc.stdin.closed:
        return False
    try:
        proc.stdin.write(json.dumps(message) + "\n")
        proc.stdin.flush()
        return True
    except (ValueError, OSError):
        return False


def _respond(request: Any, body: dict) -> None:
    _write({"type": "control_response", "response": {"subtype": "success", "request_id": request, "response": body}})


def summary(name: str, given: dict) -> str:
    if name == "Bash":
        return str(given.get("command") or "")[:400]
    path = given.get("file_path") or given.get("notebook_path") or given.get("path")
    if path:
        return str(path)[:400]
    return json.dumps(given, ensure_ascii=False)[:240] if given else ""


def _decide(request: str, asked: dict, gen: int) -> None:
    name, given = str(asked.get("tool_name") or ""), asked.get("input") or {}
    if AGENT.mode == "plan" or name == "ExitPlanMode":
        return _respond(request, {"behavior": "deny", "message": "Plan mode is on in FormBench: describe the plan, and the person changes the mode to carry it out."})
    if name == "AskUserQuestion":
        return _respond(request, {"behavior": "deny", "message": "Questions cannot be shown here: ask in your reply instead."})
    gate = {"event": threading.Event(), "allow": False}
    AGENT.waiting[request] = gate
    publish({"type": "permission", "id": request, "tool": name, "summary": summary(name, given)})
    gate["event"].wait(PERMISSION_SECONDS)
    AGENT.waiting.pop(request, None)
    publish({"type": "permission_done", "id": request, "allowed": bool(gate["allow"])})
    if AGENT.gen != gen:
        return None
    if gate["allow"]:
        return _respond(request, {"behavior": "allow", "updatedInput": given})
    return _respond(request, {"behavior": "deny", "message": f"The person declined this {name} call. Do not try it again the same way; say what you would have done instead."})


def answer(request: str, allow: bool) -> bool:
    gate = AGENT.waiting.get(request)
    if gate is None:
        return False
    gate["allow"] = allow
    gate["event"].set()
    return True


def _text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(x.get("text") or "") for x in content if isinstance(x, dict) and x.get("type") == "text")
    return ""


def _on_stream(event: dict) -> None:
    kind = event.get("type")
    if kind == "message_start":
        AGENT.message = str((event.get("message") or {}).get("id") or time.time())
        return
    block = f"{AGENT.message}:{event.get('index', 0)}"
    if kind == "content_block_start":
        what = (event.get("content_block") or {}).get("type")
        if what in ("text", "thinking"):
            AGENT.streamed.add(AGENT.message)
            publish({"type": "block", "id": block, "kind": what})
    elif kind == "content_block_delta":
        delta = event.get("delta") or {}
        piece = {"text_delta": delta.get("text"), "thinking_delta": delta.get("thinking")}.get(str(delta.get("type")))
        if piece:
            publish({"type": "delta", "id": block, "text": piece})


def _on_assistant(message: dict) -> None:
    mid = str(message.get("id") or "")
    for at, block in enumerate(message.get("content") or []):
        if not isinstance(block, dict):
            continue
        kind = block.get("type")
        if kind == "tool_use":
            name = str(block.get("name") or "")
            publish({"type": "tool", "id": str(block.get("id") or ""), "name": name, "summary": summary(name, block.get("input") or {})})
        elif kind in ("text", "thinking") and mid not in AGENT.streamed:
            publish({"type": "block", "id": f"{mid}:{at}", "kind": kind})
            publish({"type": "delta", "id": f"{mid}:{at}", "text": str(block.get(kind) or "")})


def _on_results(message: dict) -> None:
    content = message.get("content")
    for block in content if isinstance(content, list) else []:
        if isinstance(block, dict) and block.get("type") == "tool_result":
            publish({"type": "tool_result", "id": str(block.get("tool_use_id") or ""), "text": _text(block.get("content"))[:2000], "error": bool(block.get("is_error"))})


def _on_end(event: dict) -> None:
    AGENT.session = event.get("session_id") or AGENT.session
    bad = bool(event.get("is_error")) or event.get("subtype") not in (None, "success")
    text = str(event.get("result") or "")
    if bad and ("login" in text.lower() or "api key" in text.lower()):
        text += " Open Claude Code here with the robot button, sign in with /login, then send this again."
    publish({"type": "result", "ok": not bad, "text": text if bad else ""})
    set_state("ready")


def _on_event(event: dict, gen: int) -> None:
    kind, parent = event.get("type"), event.get("parent_tool_use_id")
    if kind == "stream_event" and not parent:
        _on_stream(event.get("event") or {})
    elif kind == "assistant":
        _on_assistant(event.get("message") or {})
    elif kind == "user" and not parent:
        _on_results(event.get("message") or {})
    elif kind == "system" and event.get("subtype") == "init":
        AGENT.session = event.get("session_id") or AGENT.session
        set_state("busy" if AGENT.state == "busy" else "ready")
    elif kind == "control_request":
        asked = event.get("request") or {}
        if asked.get("subtype") == "can_use_tool":
            threading.Thread(target=_decide, args=(str(event.get("request_id")), asked, gen), daemon=True).start()
        else:
            _respond(event.get("request_id"), {})
    elif kind == "result":
        _on_end(event)


def _read(proc: subprocess.Popen, gen: int) -> None:
    for line in proc.stdout or ():
        if AGENT.gen != gen:
            return
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if isinstance(event, dict):
            _on_event(event, gen)
    if AGENT.gen != gen:
        return
    tail = " ".join(AGENT.errors[-3:]).strip()
    AGENT.proc = None
    publish({"type": "notice", "text": f"Claude Code stopped{': ' + tail if tail else '.'}"})
    set_state("exited")


def _drain(proc: subprocess.Popen, gen: int) -> None:
    for line in proc.stderr or ():
        if AGENT.gen != gen:
            return
        AGENT.errors.append(line.rstrip())
        del AGENT.errors[:-20]


def words(path: str, mode: str, session: str | None) -> list[str]:
    out = [path, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
           "--permission-prompt-tool", "stdio", "--permission-mode", MODES[mode], "--mcp-config", programs.CLAUDE_FILE, "--strict-mcp-config",
           "--allowedTools", f"mcp__{programs.SERVER}", "--append-system-prompt", NOTE]
    return [*out, "--resume", session] if session else out


def _launch(path: str, home: Path, mode: str) -> subprocess.Popen:
    env = programs.child_env(path) | programs.server_env()
    try:
        argv = agent_lookup.start_argv(words(path, mode, AGENT.session))
        return subprocess.Popen(argv, cwd=str(home), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                text=True, encoding="utf-8", errors="replace", bufsize=1, **programs.quiet())
    except (OSError, agent_lookup.CommandLineRefused) as exc:
        set_state("exited")
        raise terminal.TerminalError(f"Claude Code could not start: {exc}") from None


def start(mode: str = "ask", fresh: bool = False) -> dict:
    if mode not in MODES:
        raise terminal.TerminalError("The mode is ask, auto-edits or plan.")
    with AGENT.starting:
        if AGENT.running() and AGENT.mode == mode and not fresh:
            return AGENT.describe()
        found = programs.usable("claude")
        if AGENT.proc is not None:
            stop(quiet=True)
        if fresh:
            AGENT.session = None
            publish({"type": "reset"})
        AGENT.mode = mode
        home = programs.folder("claude")
        programs.connect("claude", home)
        AGENT.gen += 1
        gen = AGENT.gen
        AGENT.errors.clear()
        AGENT.streamed.clear()
        set_state("starting")
        proc = AGENT.proc = _launch(str(found.path), home, mode)
        for work, name in ((_read, "chat-read"), (_drain, "chat-errors")):
            threading.Thread(target=work, args=(proc, gen), name=name, daemon=True).start()
        _write({"type": "control_request", "request_id": "formbench-init", "request": {"subtype": "initialize", "hooks": None}})
        set_state("ready")
        return AGENT.describe()


def send(text: str) -> dict:
    said = text.strip()[:MAX_TEXT]
    if not said:
        raise terminal.TerminalError("There is nothing to send.")
    if not AGENT.running():
        raise terminal.TerminalError("Claude Code is not running. Send the message again to start it.")
    if AGENT.state == "busy":
        raise terminal.TerminalError("Claude Code is still answering. Wait for it, or press Stop.")
    publish({"type": "user", "text": said})
    set_state("busy")
    if not _write({"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": said}]}, "parent_tool_use_id": None, "session_id": ""}):
        set_state("exited")
        raise terminal.TerminalError("Claude Code did not take the message.")
    return AGENT.describe()


def _end(proc: subprocess.Popen) -> None:
    try:
        proc.terminate()
        proc.wait(timeout=3)
    except subprocess.TimeoutExpired:
        proc.kill()
    except OSError:
        return


def stop(quiet: bool = False) -> dict:
    proc, was = AGENT.proc, AGENT.state
    AGENT.gen += 1
    AGENT.proc = None
    for gate in list(AGENT.waiting.values()):
        gate["event"].set()
    if proc is not None:
        _end(proc)
    if not quiet:
        if was == "busy":
            publish({"type": "result", "ok": True, "text": ""})
        publish({"type": "notice", "text": "Stopped."})
    set_state("stopped")
    return AGENT.describe()


def status() -> dict:
    known = programs.report()["claude"]
    return {key: known[key] for key in ("installed", "version", "signedIn", "install")} | AGENT.describe()


def follow() -> asyncio.Queue:
    queue: asyncio.Queue = asyncio.Queue()
    for event in [*AGENT.log, {"type": "state", **AGENT.describe()}]:
        queue.put_nowait(event)
    AGENT.subscribers.add(queue)
    return queue


@lifecycle.on_shutdown
def end_chat() -> None:
    if AGENT.proc is not None:
        stop(quiet=True)
