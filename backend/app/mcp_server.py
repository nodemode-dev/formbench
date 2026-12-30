import contextvars
import json
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from functools import cached_property
from typing import Any
from urllib.parse import unquote

import mcp_types as types
from mcp.server import Server
from mcp.server.caching import CacheHint
from mcp.shared.exceptions import MCPError

from app.core import config
from app.models.account import RANK
from app.version import VERSION

# Set while run_command dispatches: its id is free text, so the window never offers "always" for it.
FREE_TEXT = contextvars.ContextVar("formbench_mcp_free_text", default=False)

Caller = Callable[[Any, str, dict], Awaitable[Any]]
RESULT_CAP = 60_000
SCHEME = "formbench://"
KEEP = ("type", "description", "enum", "items", "properties", "maxLength", "minLength", "minimum", "maximum", "maxItems", "minItems", "default")
REVERSIBLE = frozenset({"follows.set", "votes.cast", "notifications.read"})
IDEMPOTENT = ("set", "update", "edit", "rename", "cast", "read", "mark", "sync", "refresh", "verify", "import", "export")
OPEN_WORLD = frozenset({"tickets.open", "tickets.sync", "releases.refresh", "submissions.list", "submissions.send", "reviews.queue", "reviews.decide", "reviews.setup"})
NAMES = {
    "products.list": "list_products", "products.get": "get_product", "comparisons.get": "get_comparison",
    "sessions.start": "start_test_session", "sessions.record": "record_result", "sessions.finish": "finish_test_session",
    "reports.list": "list_reports", "reports.get": "get_report", "reports.similar": "find_similar_reports",
    "reports.submit": "submit_report", "reports.reproduce": "reproduce_report", "reports.set_status": "set_report_status",
    "reports.mark_duplicate": "mark_duplicate_report", "reports.verify": "verify_report", "tickets.open": "open_ticket",
    "comments.add": "add_comment",
    "stage.apps": "list_stage_apps", "stage.open": "open_stage_app", "stage.stop": "stop_stage_app", "stage.install": "get_install_link",
}
_ID = re.compile(r"\b[a-z][a-z_]*\.[a-z][a-z_]*\b")
_TYPES = {"string": str, "integer": int, "number": (int, float), "boolean": bool, "array": list, "object": dict}

PROMPTS = (
    ("run_parity_check", "Test a Form app against its FormBench comparison and record what you saw",
     (("product", "The app's id, for example formvis (list_products gives them)", True),
      ("release", "The release to test; the product's current release when empty", False))),
    ("file_bug_from_failure", "Turn something that broke in a Form app into a FormBench bug report, without duplicates",
     (("product", "The app's id, for example formvis", True), ("what_happened", "What you did and what went wrong", True))),
    ("triage_reports", "Review open FormBench reports and recommend what should happen to each",
     (("product", "Limit to one app's id; every app when empty", False),)),
)


@dataclass(frozen=True, eq=False)
class View:
    commands: list[dict]
    role: str = "visitor"
    scopes: frozenset[str] | None = None
    signed_in: bool = False
    hidden: frozenset[str] = frozenset()

    @cached_property
    def by_id(self) -> dict[str, dict]:
        return {c["id"]: c for c in self.commands}

    @cached_property
    def by_tool(self) -> dict[str, dict]:
        out: dict[str, dict] = {}
        for c in sorted(self.commands, key=lambda c: c["id"]):
            name = tool_name(c)
            if name != "run_command":
                out.setdefault(name, c)
        return out

    def tool(self, cid: str) -> str:
        c = self.by_id.get(cid)
        return tool_name(c) if c is not None else NAMES.get(cid, f"run_command with id {cid}")

    def allows(self, c: dict) -> bool:
        if c["id"] in self.hidden:
            return False
        if self.scopes is not None and c.get("scope", "read") not in self.scopes:
            return False
        need = c.get("role", "visitor")
        if not self.signed_in or self.role == "banned":
            return not c.get("mutates", True) and need == "visitor"
        return need == "visitor" or RANK.get(self.role, -1) >= RANK.get(need, len(RANK))

    def visible(self) -> list[dict]:
        return [c for c in self.by_tool.values() if self.allows(c)]


Catalogue = Callable[[Any], Awaitable[View]]


def tool_name(c: dict) -> str:
    return c.get("tool") or c["id"].replace(".", "_")


def for_agents(text: str, view: View) -> str:
    return _ID.sub(lambda m: tool_name(view.by_id[m.group(0)]) if m.group(0) in view.by_id else m.group(0), text or "")


def describe(c: dict, view: View) -> str:
    text = f"{for_agents(c.get('description') or c.get('label', ''), view)} {c.get('when', '')} (FormBench command {c['id']})"
    return " ".join(text.split())[:2000]


def schema(params: Mapping[str, dict]) -> dict:
    props: dict[str, dict] = {}
    required = []
    for name, spec in params.items():
        props[name] = {k: v for k, v in spec.items() if k in KEEP and (k != "items" or isinstance(v, dict))}
        if spec.get("required"):
            required.append(name)
    out: dict = {"type": "object", "properties": props, "additionalProperties": False}
    if required:
        out["required"] = required
    return out


def ann(title: str, *, readOnlyHint: bool, destructiveHint: bool, idempotentHint: bool, openWorldHint: bool) -> types.ToolAnnotations:
    hints = {"readOnlyHint": readOnlyHint, "destructiveHint": destructiveHint, "idempotentHint": idempotentHint, "openWorldHint": openWorldHint}
    if not isinstance(title, str) or not title.strip():
        raise TypeError("every FormBench MCP tool needs a title")
    if not all(isinstance(v, bool) for v in hints.values()):
        raise TypeError(f"{title}: readOnlyHint, destructiveHint, idempotentHint and openWorldHint are each true or false")
    if readOnlyHint and destructiveHint:
        raise TypeError(f"{title}: a read-only tool cannot be destructive")
    return types.ToolAnnotations(title=title, read_only_hint=readOnlyHint, destructive_hint=destructiveHint, idempotent_hint=idempotentHint,
                                 open_world_hint=openWorldHint)


def hints_for(c: dict) -> types.ToolAnnotations:
    verb = c["id"].rsplit(".", 1)[-1]
    mutates = c.get("mutates", True) is not False
    return ann(c.get("label") or c["id"], readOnlyHint=not mutates, destructiveHint=mutates and c["id"] not in REVERSIBLE,
               idempotentHint=not mutates or verb.startswith(IDEMPOTENT), openWorldHint=c["id"] in OPEN_WORLD)


def to_tools(view: View) -> list[types.Tool]:
    tools = []
    for c in view.visible():
        tools.append(types.Tool(
            name=tool_name(c), title=c.get("label") or c["id"], description=describe(c, view), input_schema=schema(c.get("params") or {}),
            annotations=hints_for(c),
        ))
    if view.signed_in:
        tools.append(types.Tool(
            name="run_command", title="Run any FormBench command",
            description="Runs one FormBench engine command by its dotted id (the id at the end of every tool's description, for example reports.submit) "
                        "with its params object, under the same role and token scopes as every other tool. Use only when no other tool here covers it.",
            input_schema={"type": "object", "properties": {"id": {"type": "string", "description": "The dotted command id, for example reports.submit"},
                                                             "params": {"type": "object", "description": "The command's parameters"}},
                          "required": ["id"], "additionalProperties": False},
            annotations=ann("Run any FormBench command", readOnlyHint=False, destructiveHint=True, idempotentHint=False, openWorldHint=False),
        ))
    return tools


def coerce(params: Mapping[str, Any], spec: Mapping[str, dict]) -> dict:
    out = dict(params)
    for name, value in params.items():
        kind = (spec.get(name) or {}).get("type")
        if kind not in _TYPES or value is None or (isinstance(value, _TYPES[kind]) and not (kind in ("integer", "number") and isinstance(value, bool))):
            continue
        if kind == "string" and isinstance(value, int | float) and not isinstance(value, bool):
            out[name] = str(value)
        elif isinstance(value, str):
            text = value.strip()
            if kind == "integer" and re.fullmatch(r"-?\d+", text):
                out[name] = int(text)
            elif kind == "number" and re.fullmatch(r"-?\d+(\.\d+)?", text):
                out[name] = float(text) if "." in text else int(text)
            elif kind == "boolean" and text.lower() in ("true", "false"):
                out[name] = text.lower() == "true"
            elif kind in ("array", "object") and text[:1] in "[{":
                try:
                    parsed = json.loads(text)
                except ValueError:
                    continue
                if isinstance(parsed, _TYPES[kind]):
                    out[name] = parsed
    return out


def as_text(result: Any) -> str:
    text = result if isinstance(result, str) else json.dumps(result, ensure_ascii=False, separators=(",", ":"), default=str)
    if len(text) <= RESULT_CAP:
        return text
    return text[:RESULT_CAP] + f"\n[cut at {RESULT_CAP} of {len(text)} characters; ask for less (limit, filters) or read one item at a time]"


def structured(result: Any) -> dict | None:
    text = json.dumps(result, ensure_ascii=False, separators=(",", ":"), default=str)
    if len(text) > RESULT_CAP:
        return None
    plain = json.loads(text)
    return plain if isinstance(plain, dict) else {"value": plain}


def failure(exc: Exception, view: View, site: str) -> str:
    status = getattr(exc, "status", 500)
    text = for_agents(str(exc), view).rstrip(".")
    if status == 401:
        return (f"{text}. This needs a FormBench personal access token: create one at {site}/settings under Access tokens, "
                "then connect with the header Authorization: Bearer followed by the token.")
    if status == 403 and "scope" in text and "outside agents" not in text:
        return f"{text}. Create a token with that scope at {site}/settings under Access tokens and reconnect with it."
    return f"{text}."


def client_of(ctx: Any) -> str:
    try:
        info = ctx.session.client_params.client_info
        return f"{info.name} {info.version or ''}".strip()
    except AttributeError:
        return ""


def _cell(value: Any) -> str:
    text = " ".join(str("" if value is None else value).split())
    return text.replace("|", "\\|") or "-"


def _line(value: Any) -> str:
    return " ".join(str("" if value is None else value).split())


def _who(ref: Any) -> str:
    if not isinstance(ref, dict) or not ref.get("handle"):
        return "someone"
    return f"{ref.get('display_name') or ref['handle']} (@{ref['handle']})"


def _when(stamp: Any) -> str:
    text = str(stamp or "")
    return f"{text[:10]} {text[11:16]} UTC" if len(text) >= 16 and text[10:11] == "T" else (text or "-")


def _env(env: Any) -> str:
    if not isinstance(env, dict):
        return _line(env)
    system = " ".join(str(env[k]) for k in ("os", "os_version") if env.get(k))
    return ", ".join(p for p in (system, _line(env.get("hardware")), _line(env.get("notes"))) if p)


def _num(value: Any) -> str:
    return f"{float(value or 0):g}"


def _pct(score: Any) -> str:
    if not isinstance(score, dict) or not score.get("n"):
        return "-"
    return f"{round(100 * float(score.get('pts') or 0) / float(score['n']), 1):g}%"


def _grade(cell: Any) -> str:
    grade = cell.get("grade") if isinstance(cell, dict) else cell
    mark = "*" if isinstance(cell, dict) and cell.get("starred") else ""
    return str(grade).replace("_", " ").capitalize() + mark if grade else "-"


def _place(s: Any) -> str:
    if not isinstance(s, dict):
        return "-"
    if s.get("rank"):
        return f"{s['rank']} of {s.get('of')}"
    if s.get("unranked") == "coverage":
        score = s.get("parity") if isinstance(s.get("parity"), dict) else s
        return f"not ranked, graded on {score.get('n', 0)} of {score.get('total', 0)} rows"
    return "-"


def _starred(score: Any) -> str:
    if not isinstance(score, dict) or not score.get("starred"):
        return "0"
    return f"{score['starred']} of {score.get('n')}, {score.get('pct_read'):g}% if confirmed"


def _section(out: list[str], title: str, text: Any) -> None:
    if text and str(text).strip():
        out += ["", f"## {title}", "", str(text).strip()]


def _seen(found: Any) -> str | None:
    if not isinstance(found, dict) or not found.get("observed"):
        return None
    if found.get("verified"):
        return f"{found['observed']} (verified)"
    testers = int(found.get("testers") or 0)
    return f"{found['observed']} ({testers} testers saw the same)" if testers > 1 else str(found["observed"])


def comparison_md(c: dict, site: str, status: dict | None = None) -> str:
    pid = str(c.get("product") or "")
    names = c.get("lane_names") or {}
    name = names.get(pid) or pid
    lanes = [str(lane) for lane in c.get("lanes") or []]
    cats = {str(cat.get("id")): cat for cat in c.get("categories") or [] if isinstance(cat, dict)}
    scores = c.get("scores") or {}
    tested = c.get("tested") or {}
    fresh = c.get("freshness") or {}
    verified = (status or {}).get("rows") or {}
    version = (tested.get(pid) or {}).get("version")
    baseline = names.get(c.get("baseline")) or c.get("baseline_label")
    facts = [f"{name} {version}" if version else name]
    facts += [f"baseline {baseline}"] if baseline else []
    facts += [f"status {c['status']}"] if c.get("status") else []
    facts += [f"parity release {c['release']['version']}"] if (c.get("release") or {}).get("version") else []
    out = [f"# {_line(name)} parity", "", " · ".join(facts), "", f"Page: {site}/compare/{pid}"]
    if c.get("headline"):
        out += ["", _line(c["headline"])]
    if c.get("baseline_note"):
        out += ["", f"Baseline: {_line(c['baseline_note'])}"]
    out += ["", "## Scores", "", "Per lane: Full 1, Partial 0.5, None 0; untested cells are left out and counted beside the score. "
            "A grade with an asterisk has fewer than three separate sources and counts half until there are three. A lane is ranked when at least "
            "90 percent of the rows are graded. Beyond is a grade of its own, for what the replaced product does not have; it and Reference are never "
            "added into parity.", "",
            "| Lane | Tested | Parity | Rank | With an asterisk | Beyond | Beyond rank | Beyond with an asterisk | Reference | Untested | Fresh |",
            "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for lane in lanes:
        s = scores.get(lane) or {}
        parity = s.get("parity") or {}
        when = tested.get(lane) or {}
        extra = s.get("beyond") or {}
        days = (fresh.get(lane) or {}).get("days")
        stale = (fresh.get(lane) or {}).get("stale")
        out.append(f"| {_cell(names.get(lane) or lane)} | {_cell(' '.join(x for x in (when.get('version'), when.get('date')) if x))} | "
                   f"{_pct(parity)} | {_place(s)} | {_starred(parity)} | {_pct(extra)} | {_place(extra)} | {_starred(extra)} | {_pct(s.get('reference'))} | "
                   f"{parity.get('untested', 0)} | {'stale' if stale else '-' if days is None else f'{days} days'} |")
    community = (status or {}).get("community")
    if isinstance(community, dict):
        pct = community.get("pct")
        out += ["", f"What testers saw on release {(status or {}).get('release') or '-'}: "
                    f"{'-' if pct is None else f'{float(pct):g}%'} over the {community.get('agreed_rows', 0)} of {community.get('scored_rows', 0)} scored rows "
                    f"with a settled outcome (coverage {float(community.get('coverage_pct') or 0):g}%), {community.get('verified_rows', 0)} of them verified by "
                    "nodemode-ai or gbarnai. It is shown beside the official score and never changes it."]
    head = "| Row | Category | Feature | " + " | ".join(_cell(names.get(lane) or lane) for lane in lanes) + " | Community | Scored |"
    rule = "| --- | --- | --- | " + " | ".join("---" for _ in lanes) + " | --- | --- |"
    for section in ("parity", "reference", "beyond"):
        rows = [r for r in c.get("rows") or [] if (r.get("section") or "parity") == section]
        if not rows:
            continue
        out += ["", f"## {section.capitalize()} rows", "", head, rule]
        for row in rows:
            grades = row.get("grades") or {}
            seen = verified.get(row.get("id"), {}) if isinstance(verified, dict) else {}
            cat = cats.get(str(row.get("category"))) or {}
            out.append(f"| {_cell(row.get('id'))} | {_cell(cat.get('name') or row.get('category'))} | {_cell(row.get('feature'))} | "
                       + " | ".join(_grade(grades.get(lane)) for lane in lanes)
                       + f" | {_cell(_seen(seen))} | {_scored(row, section)} |")
    out += ["", "Evidence, sources, gaps and probes for one row: get the row by its id."]
    return "\n".join(out) + "\n"


def _scored(row: dict, section: str) -> str:
    if row.get("retired_in"):
        return "retired"
    return "yes" if section == "beyond" or (section == "parity" and row.get("scored") is not False) else "no"


def _said(row: dict, key: str) -> Any:
    return (row.get("result") or row.get("draft") or {}).get(key)


def _suggested(row: dict) -> str:
    found = _said(row, "suggestion") or {}
    return f"{found.get('kind')}: {found.get('text')}" if found.get("text") else ""


def report_md(detail: dict, site: str) -> str:
    r = detail.get("report") or {}
    rid = r.get("id", "")
    status = r.get("status", "-") + (f" ({_line(r['status_note'])})" if r.get("status_note") else "")
    fields = [("Kind", r.get("kind")), ("Status", status), ("Product", r.get("product") or r.get("site")), ("Release", r.get("release")),
              ("Severity", r.get("severity")), ("Environment", _env(r.get("environment"))), ("Author", f"{_who(r.get('author'))} via {r.get('via') or '-'}"),
              ("Filed", _when(r.get("created_at"))), ("Updated", _when(r.get("updated_at"))),
              ("Verified", f"{_when(r['verified_at'])} by {r.get('verified_via') or '-'}" if r.get("verified_at") else None),
              ("Fixed in", r.get("fixed_in")), ("Duplicate of", f"report {r['duplicate_of']}" if r.get("duplicate_of") else None),
              ("Activity", f"{r.get('up', 0)} upvotes, {r.get('reproductions', 0)} reproductions, {r.get('comments', 0)} comments")]
    ticket = detail.get("ticket")
    if isinstance(ticket, dict):
        where = f"{ticket.get('repo')}#{ticket['number']}" if ticket.get("number") else ticket.get("repo")
        fields.append(("Ticket", f"{where} ({ticket.get('state')}) {ticket.get('url') or ''}".strip()))
    fields.append(("Page", f"{site}/reports/{rid}"))
    out = [f"# Report {rid}: {_line(r.get('title'))}", "", "| Field | Value |", "| --- | --- |"]
    out += [f"| {label} | {_cell(value)} |" for label, value in fields if value not in (None, "")]
    _section(out, "Description", r.get("body"))
    _section(out, "Steps to reproduce", r.get("steps"))
    _section(out, "Expected", r.get("expected"))
    _section(out, "Actual", r.get("actual"))
    rows = detail.get("rows") or []
    if rows:
        out += ["", "## Capability rows", ""] + [f"- {row.get('id')}: {_line(row.get('feature'))}" for row in rows if isinstance(row, dict)]
    reps = detail.get("reproductions") or []
    out += ["", f"## Reproductions ({len(reps)})", ""]
    out += [f"- {_who(p.get('account'))} on {p.get('release') or 'an unnamed release'}" + (f", {_env(p.get('environment'))}" if _env(p.get("environment")) else "")
            + f", via {p.get('via') or '-'}, {_when(p.get('created_at'))}" + (f": {_line(p.get('note'))}" if p.get("note") else "") for p in reps] or ["- none yet"]
    history = detail.get("history") or []
    if history:
        out += ["", "## Status history", ""]
        out += [f"- {_when(h.get('at'))}: {h.get('from_status')} to {h.get('to_status')} by {_who(h.get('account'))}" + (f": {_line(h.get('note'))}" if h.get("note") else "")
                for h in history]
    files = detail.get("attachments") or []
    if files:
        out += ["", "## Attachments", ""]
        out += [f"- {f.get('name')} ({f.get('mime')}, {int(f.get('size') or 0) // 1024} KB): {site}{f.get('url', '')}" for f in files if isinstance(f, dict)]
    dupes = detail.get("duplicates") or []
    if dupes:
        out += ["", "## Duplicates of this report", ""] + [f"- report {d.get('id')}: {_line(d.get('title'))} ({d.get('status')})" for d in dupes]
    return "\n".join(out) + "\n"


def session_md(detail: dict, site: str) -> str:
    s = detail.get("session") or {}
    sid = s.get("id", "")
    agent = s.get("agent") or {}
    mode = s.get("mode") or "-"
    if mode == "agent" and any(agent.get(k) for k in ("client", "model")):
        mode += f" ({', '.join(str(agent[k]) for k in ('client', 'model') if agent.get(k))})"
    fields = [("Tester", _who(s.get("account"))), ("Product", s.get("product")), ("Release", s.get("release")), ("Mode", mode), ("Status", s.get("status")),
              ("Environment", _env(s.get("environment"))), ("Started", _when(s.get("started_at"))),
              ("Finished", _when(s.get("finished_at")) if s.get("finished_at") else None),
              ("Progress", f"{s.get('rows_done', 0)} of {s.get('rows_total', 0)} rows"), ("Transcript", "attached" if s.get("has_transcript") else "none"),
              ("Page", f"{site}/test/{sid}")]
    out = [f"# Test session {sid}: {s.get('product', '')} {s.get('release', '')}".rstrip(), "", "| Field | Value |", "| --- | --- |"]
    out += [f"| {label} | {_cell(value)} |" for label, value in fields if value not in (None, "")]
    _section(out, "Summary", s.get("summary"))
    cats = detail.get("categories") or []
    out += ["", "## Results", "", "| Row | Category | Feature | Official | Observed | Note | Suggestion |", "| --- | --- | --- | --- | --- | --- | --- |"]
    for row in detail.get("rows") or []:
        cat = int(row.get("cat") or 0)
        cat_name = (cats[cat].get("short") or cats[cat].get("name")) if 0 <= cat < len(cats) and isinstance(cats[cat], dict) else cat + 1
        result = row.get("result") or {}
        out.append(f"| {_cell(row.get('id'))} | {_cell(cat_name)} | {_cell(row.get('feature'))} | {_grade(row.get('official'))} | "
                   f"{_cell(result.get('observed') or 'not tested')} | {_cell(_said(row, 'note'))} | {_cell(_suggested(row))} |")
    return "\n".join(out) + "\n"


def _instructions(site: str, names: Mapping[str, str]) -> str:
    def t(cid: str) -> str:
        return names.get(cid) or NAMES[cid]
    return (
        "FormBench measures how close each Form desktop app by nodemode-ai is to the software it replaces. Every app has a comparison: capability rows "
        "graded Full, Partial or None in each lane (the Form app, its rivals, the baseline) with an official score per lane. People test the apps and "
        "record results per row on the current release, report bugs, request features, vote, answer polls and leave feedback; maintainers verify and "
        "turn reports into GitHub tickets.\n\n"
        "Every tool here is the same engine command the website runs, so whatever you do appears live for everyone on the site under the person's "
        "account. Reading needs no sign-in. Anything that writes needs a personal access token, which the person creates on the site under Settings, "
        f"Access tokens ({site}/settings) and connects as Authorization: Bearer followed by the token. The tool list shows only what this connection's "
        "role and token scopes allow; each description ends with its command id, which run_command also accepts. In the desktop app an "
        "outside agent works as a tester: every change first asks the person in the FormBench window (deny, allow once, or always allow "
        "that action) and waits up to 90 s, and minting or revoking tokens, changing passkeys or roles, and deleting are refused.\n\n"
        f"The app under test: {t('stage.apps')} says which Form apps are installed or running on this computer and at which version; {t('stage.open')} "
        f"starts one and shows it to the person on the Stage page; {t('stage.stop')} ends one that FormBench started; {t('stage.install')} gives the link "
        "with which the person installs a missing one. Drive the app itself through its own MCP server or command line.\n\n"
        f"Testing: {t('sessions.start')} with product, release, mode agent, agent set to your client and model, and a scope (nothing for every check, or "
        f"grades with any of full, partial and none, or categories, or rows); then {t('sessions.record')} once per capability row with observed works, "
        "partial, broken or missing, a note with concrete evidence (what you did, what you saw, versions, file names) and, when you have one, a "
        "suggestion (kind improve, setting, grade or check, and a text), or skip when you could not test it; then "
        f"{t('sessions.finish')} with a transcript of what you did and a short summary. Then tell the person to look at it and submit it.\n\n"
        f"Reporting: search for similar reports first ({t('reports.similar')}, or {t('reports.list')} with q). If one matches, "
        f"{t('reports.reproduce')} with your release and environment instead of filing a duplicate; otherwise {t('reports.submit')} with steps, "
        "expected and actual.\n\n"
        "Benchmarks: a finished session can go to formai.tools/benchmarks/, but only the person sends it, from the FormBench window, after looking at "
        "every row, note and picture. An agent cannot send, save or review one. A result is verified only when nodemode-ai or gbarnai has reviewed it.\n\n"
        "Rules: never record an outcome you did not observe. Never verify, close, triage or change the status of anything for the person unless "
        "they asked for it. Show the person what you are about to file, post or vote and confirm before calling the tool. Pass ids from results "
        "(products such as formvis, rows such as formvis.r001, targets such as report:12) instead of guessing them.\n\n"
        "Resources, as Markdown: formbench://comparison/{product} (capability table, lane grades and scores), formbench://report/{id} (fields, "
        "reproductions and status history), formbench://session/{id} (a test session and its results)."
    )


def build(call: Caller, catalogue: Catalogue, *, site: str | None = None, names: Mapping[str, str] | None = None) -> Server:
    base = (site or config.PUBLIC_URL).rstrip("/")
    known = dict(names or {})

    async def fetch(ctx: Any, view: View, cid: str, **params: Any) -> Any:
        spec = (view.by_id.get(cid) or {}).get("params") or {}
        try:
            return await call(ctx, cid, coerce(params, spec))
        except Exception as exc:
            raise MCPError(code=types.INVALID_PARAMS, message=failure(exc, view, base)) from None

    async def list_tools(ctx: Any, params: Any) -> types.ListToolsResult:
        return types.ListToolsResult(tools=to_tools(await catalogue(ctx)))

    async def call_tool(ctx: Any, params: types.CallToolRequestParams) -> types.CallToolResult:
        view = await catalogue(ctx)
        args = dict(params.arguments or {})
        if params.name == "run_command":
            cid, cparams = str(args.get("id") or "").strip(), args.get("params") or {}
            if isinstance(cparams, str):
                try:
                    cparams = json.loads(cparams or "{}")
                except ValueError:
                    cparams = None
            spec = view.by_id.get(cid)
            if not isinstance(cparams, dict):
                return _error("run_command takes params as a JSON object of the command's parameters.")
        else:
            spec = view.by_tool.get(params.name)
            cid, cparams = (spec or {}).get("id", ""), args
        if spec is None:
            return _error(f"FormBench has no tool or command named {cid or params.name}. List the tools again, or pass a dotted command id "
                          "from the end of a tool's description to run_command.")
        mark = FREE_TEXT.set(params.name == "run_command")
        try:
            result = await call(ctx, cid, coerce(cparams, spec.get("params") or {}))
        except Exception as exc:
            return _error(failure(exc, view, base))
        finally:
            FREE_TEXT.reset(mark)
        return types.CallToolResult(content=[types.TextContent(type="text", text=as_text(result))], structured_content=structured(result))

    async def list_resources(ctx: Any, params: Any) -> types.ListResourcesResult:
        try:
            overview = await call(ctx, "overview.get", {})
        except Exception:
            return types.ListResourcesResult(resources=[])
        board = overview.get("board") if isinstance(overview, dict) else None
        out = []
        for b in board if isinstance(board, list) else []:
            if not isinstance(b, dict) or not b.get("product"):
                continue
            pid, name = b["product"], b.get("name") or b["product"]
            rival = (b.get("baseline") or {}).get("name") or "its rivals"
            parity = b.get("parity")
            score = "-" if parity is None else f"{float(parity):g}%"
            extra = b.get("beyond_score") or {}
            rank = f", rank {b['rank']} of {b.get('of')}" if b.get("rank") else ", not ranked" if b.get("unranked") else ""
            rank += f"; Beyond {float(extra['pct']):g}%, rank {extra['rank']} of {extra.get('of')}" if extra.get("rank") else ""
            out.append(types.Resource(uri=f"{SCHEME}comparison/{pid}", name=pid, title=f"{name} against {rival}", mime_type="text/markdown",
                                      description=f"Capability table, lane grades and scores of {name} against {rival}; "
                                                  f"official parity score {score}{rank}"))
        return types.ListResourcesResult(resources=out)

    async def list_templates(ctx: Any, params: Any) -> types.ListResourceTemplatesResult:
        return types.ListResourceTemplatesResult(resource_templates=[
            types.ResourceTemplate(uri_template=f"{SCHEME}comparison/{{product}}", name="comparison", title="Comparison of one Form app",
                                   description="Capability table with lane grades, the official scores and what testers saw", mime_type="text/markdown"),
            types.ResourceTemplate(uri_template=f"{SCHEME}report/{{id}}", name="report", title="Report",
                                   description="A bug, feature request, idea or feedback with its fields, reproductions and status history", mime_type="text/markdown"),
            types.ResourceTemplate(uri_template=f"{SCHEME}session/{{id}}", name="session", title="Test session",
                                   description="A test session with its results per capability row", mime_type="text/markdown"),
        ])

    async def read_resource(ctx: Any, params: types.ReadResourceRequestParams) -> types.ReadResourceResult:
        uri = str(params.uri)
        kind, _, key = uri.removeprefix(SCHEME).partition("/") if uri.startswith(SCHEME) else ("", "", "")
        key = unquote(key).strip("/")
        view = await catalogue(ctx)
        if kind == "comparison" and re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,31}", key):
            data = await fetch(ctx, view, "comparisons.get", product=key)
            try:
                status = await call(ctx, "verification.status", {"product": key})
            except Exception:
                status = None
            text = comparison_md(data, base, status if isinstance(status, dict) else None)
        elif kind == "report" and key.isdigit():
            text = report_md(await fetch(ctx, view, "reports.get", report=key), base)
        elif kind == "session" and key.isdigit():
            text = session_md(await fetch(ctx, view, "sessions.get", session=key), base)
        else:
            raise MCPError(code=types.INVALID_PARAMS, message=f"FormBench has no resource {uri}; use formbench://comparison/<product>, "
                                                              "formbench://report/<id> or formbench://session/<id>")
        return types.ReadResourceResult(contents=[types.TextResourceContents(uri=uri, mime_type="text/markdown", text=text)])

    async def list_prompts(ctx: Any, params: Any) -> types.ListPromptsResult:
        return types.ListPromptsResult(prompts=[
            types.Prompt(name=n, title=d, description=d, arguments=[types.PromptArgument(name=a, description=ad, required=r) for a, ad, r in args])
            for n, d, args in PROMPTS])

    async def get_prompt(ctx: Any, params: types.GetPromptRequestParams) -> types.GetPromptResult:
        a = {k: str(v).strip() for k, v in (params.arguments or {}).items() if v is not None and str(v).strip()}
        found = next((p for p in PROMPTS if p[0] == params.name), None)
        if found is None:
            raise MCPError(code=types.INVALID_PARAMS, message=f"FormBench has no prompt {params.name}; it offers {', '.join(p[0] for p in PROMPTS)}")
        missing = [arg for arg, _, required in found[2] if required and arg not in a]
        if missing:
            raise MCPError(code=types.INVALID_PARAMS, message=f"{params.name} needs {', '.join(missing)}")
        view = await catalogue(ctx)
        product: dict = {}
        if a.get("product"):
            if "products.get" not in view.by_id:
                product = {"id": a["product"]}
            else:
                product = await fetch(ctx, view, "products.get", product=a["product"])
        text = _prompt(params.name, a, product if isinstance(product, dict) else {}, view)
        return types.GetPromptResult(description=found[1], messages=[types.PromptMessage(role="user", content=types.TextContent(type="text", text=text))])

    return Server(
        "formbench", version=VERSION, title="FormBench", description="Parity, testing and feedback for the Form app family", website_url=base,
        instructions=_instructions(base, known),
        cache_hints={"tools/list": CacheHint(ttl_ms=300_000, scope="private"), "prompts/list": CacheHint(ttl_ms=300_000, scope="private"),
                     "resources/templates/list": CacheHint(ttl_ms=300_000, scope="private"), "resources/list": CacheHint(ttl_ms=5_000, scope="private"),
                     "resources/read": CacheHint(ttl_ms=0, scope="private")},
        on_list_tools=list_tools, on_call_tool=call_tool, on_list_resources=list_resources, on_list_resource_templates=list_templates,
        on_read_resource=read_resource, on_list_prompts=list_prompts, on_get_prompt=get_prompt,
    )


def _error(text: str) -> types.CallToolResult:
    return types.CallToolResult(content=[types.TextContent(type="text", text=text)], is_error=True)


def _prompt(name: str, a: dict[str, str], product: dict, view: View) -> str:
    t = view.tool
    pid = product.get("id") or a.get("product", "")
    label = f"{product.get('name') or pid} ({pid})" if product.get("name") and product.get("name") != pid else pid
    current = (product.get("release") or {}).get("version") if isinstance(product.get("release"), dict) else None
    rival = product.get("baseline") or product.get("alt_of")
    if name == "run_parity_check":
        release = a.get("release") or current
        on = f"release {release}" if release else "its current release"
        against = f", measured against {rival}" if rival else ""
        return (
            f"Run a FormBench parity check of {label} on {on}{against}. Work only through FormBench's tools:\n\n"
            f"1. Read the comparison with {t('comparisons.get')} product={pid} (or the resource formbench://comparison/{pid}) so you know every "
            "capability row, its category and its official grade.\n"
            f"2. Start a session with {t('sessions.start')} product={pid}{f', release={release}' if release else ''}, mode agent, agent set to your "
            "client and model, and grades (any of full, partial, none), categories or rows when the person wants only part of it. Keep the session id "
            f"it returns. {t('stage.apps')} says whether the app is installed and running, and {t('stage.open')} opens it where the person can watch.\n"
            f"3. For each row, exercise the capability in the real app, then call {t('sessions.record')} with the session id, the row id, observed "
            "(works, partial, broken or missing) and a note with concrete evidence: what you did, what you saw, versions and file names. Add a "
            "suggestion (kind improve, setting, grade or check, and a text) when something should be better or the grade or the check looks wrong. Use "
            "skip for a row you could not test. Never record an outcome you did not observe.\n"
            f"4. Finish with {t('sessions.finish')}, passing a transcript of your actions and observations and a short summary. The result lists the "
            "rows another tester saw the same way and the mismatches against the official grades. Agreement is information, not verification: only "
            "nodemode-ai or gbarnai verifies a result, after the person sends the session to formai.tools from the FormBench window.\n"
            "5. Tell the person which rows disagree with the official grade. For anything broken, search similar reports first and confirm with the "
            "person before filing a bug (the file_bug_from_failure prompt walks through it)."
        )
    if name == "file_bug_from_failure":
        release = current or "the release you used"
        return (
            f"Something went wrong in {label}: {a.get('what_happened', '')}\n\n"
            "Turn it into a FormBench bug report without creating a duplicate:\n\n"
            f"1. Search first: {t('reports.similar')} with a short title and product={pid}, and {t('reports.list')} with q set to the key words, "
            f"product={pid} and status active.\n"
            f"2. If an open report describes the same failure, read it with {t('reports.get')}. If you can reproduce it, call {t('reports.reproduce')} "
            "with the report id, your release, environment and a note instead of filing a new report.\n"
            f"3. Otherwise draft the report: kind bug, product {pid}, a specific title, steps to reproduce, expected, actual, release ({release}), "
            "environment (os, os_version, hardware) and severity (low, medium, high or critical). List the capability rows it affects in rows "
            "when you know their ids.\n"
            f"4. Show the draft to the person and file it with {t('reports.submit')} only after they confirm. Share the report's page from the result."
        )
    scope = f" for {label}" if pid else ""
    maintainer = view.signed_in and RANK.get(view.role, -1) >= RANK["maintainer"]
    act = (f"Only when the person approves a specific action, apply it with {t('reports.set_status')}, {t('reports.mark_duplicate')}, "
           f"{t('reports.verify')} or {t('tickets.open')}." if maintainer else
           "This connection is not a maintainer's, so recommend only; status changes, duplicates, verification and tickets are for maintainers.")
    return (
        f"Triage the open FormBench reports{scope}.\n\n"
        f"1. List them with {t('reports.list')} status=active and sort=new{f', product={pid}' if pid else ''}. Read each with {t('reports.get')} "
        "(or the resource formbench://report/<id>).\n"
        "2. For each report note whether it is clear and reproducible (steps, expected, actual, release), how many people reproduced it, likely "
        f"duplicates ({t('reports.similar')} helps), the capability rows it touches and whether a GitHub ticket exists.\n"
        "3. Summarize for the person in a short table: report, kind, status, reproductions and your recommendation (needs information, duplicate "
        "of another report, ready to verify, ready for a ticket, decline).\n"
        f"4. Change nothing on your own. {act} If the person wants more information from a reporter, draft a comment and post it with "
        f"{t('comments.add')} once they confirm."
    )
