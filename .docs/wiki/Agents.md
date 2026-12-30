# Agents

How a coding agent runs a benchmark with FormBench, the agent dock in the window, and what an agent may and may not do.

## The short way

1. Open FormBench and press the robot button in the top bar, or View, Claude Code.
2. Type in the line at the bottom, for example "test FormLit, the missing features only". Claude Code starts on it, or the chat when that is open. Another agent is under More agents.
3. Answer its questions in the window. **Always allow this tool** on the first `record_result` saves an answer per check; it lasts until FormBench closes.
4. When it has finished, open the session, look at every row, and press **Submit to formai.tools** if you want to send it. The agent cannot.

## The agent dock

The dock of the Form apps (`frontend/src/dock/`, dock module 2.4.2), at the bottom or the right of the window. Three buttons in the top bar open it, and View has the same three:

| Button | What it opens |
| --- | --- |
| Robot | Claude Code in a terminal |
| Chat | Chat with Claude: Claude Code without a terminal. It answers in the dock and asks there before it runs or changes something. Ask, Auto-accept edits and Plan set how much it asks; Continue in Claude Code takes the same conversation to a terminal. |
| Terminal | a plain shell |

`Ctrl+J` (`Cmd+J` on a Mac) shows and hides the dock as you left it.

More agents holds Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama. FormBench ships none of them. A missing one has an Install button: it opens a tab, shows its maker's own install line and runs it there, and the agent's button appears when it is done.

- **Nothing starts by itself.** A program runs only after a press on its button or a line sent to it. A dock that was open when FormBench closed is open again at the next start, with nothing running in it. Programs go on when the dock is hidden, and end when their tab or FormBench closes.
- **It runs as you.** A program in the dock has your files and your sign-ins, like one in any terminal. FormBench does not sandbox it. The agent's own questions (which command, which file) stay the agent's.
- **Only this window.** Every dock route wants the window key, so another program, a web page or an agent cannot open, read or type into a terminal. A stream needs a ticket that works once, for one terminal, within 30 seconds. A hosted FormBench has no dock.
- **No secrets.** `FB_SECRET_KEY`, the claim code, GitHub's keys and the window key are not in a tab's environment.
- **Its folder.** An agent starts in `agent-dock/<agent>/` in FormBench's data folder, with the `formbench-test` skill and the settings that connect it to FormBench's MCP server. Other entries in those settings files are kept.
- A program somewhere unusual is found with `FB_CLAUDE_BIN`, `FB_CODEX_BIN`, `FB_OPENCODE_BIN`, `FB_GROK_BIN`, `FB_CURSOR_BIN` or `FB_ANTIGRAVITY_BIN`.

In a browser window the dock works when the window was opened from the claim link the engine printed. FormBench for Android has no dock and no MCP server (`Android.md`).

## The skill and the manifest

`.claude/skills/formbench-test/SKILL.md` teaches an agent the whole run: pick the scope, open the app, drive it through its own MCP server or commands, record an outcome, a note and a suggestion per check, attach the log, finish, and leave the sending to the person. `.agents/skills/` holds the same text for Codex and others, `AGENTS.md` points to it, and the installed app carries it.

`agents/manifest.json` (`form-agent-manifest`, version 1, as in the other Form apps) lists the MCP tools, which of them only read, how the server starts, the skill and the dock's tabs. `./formbench agents sync` writes the manifest and the mirror from the command registry; `./formbench agents sync --check` fails when one is out of date, when the shared dock module or the shared program finder was changed, or when a skill's head is wrong. The engine's tests run the check.

## What an agent may do

| | |
| --- | --- |
| Without a question | read: comparisons, sessions, reports, rankings, which apps are installed and running |
| After your answer in the window | open an app on the Stage and stop it, start a session, record, finish, file and reproduce reports, vote, comment |
| Never | submit, export or review a benchmark, make tokens, change passkeys or roles, delete, admin and maintainer commands |

A change that you allowed runs in the engine behind the window (`POST /api/agent/run`), so the window shows it at once, and an app it opened belongs to that engine: `stop_stage_app` and quitting FormBench end it. An app opened for an agent comes up on the Stage page. The agent is not given the app's claim link.

The question shows every argument in full. A long note, summary or log is shown by its first 500 characters and says how many more there are. The session shows notes and the summary in full; the log is kept with it on this computer, and no page shows it yet. A call with any other argument over 2,000 characters is refused before you are asked.

An agent that connects or leaves does not touch the apps you have open on the Stage. An app ends with the FormBench that opened it, or at the next start when that FormBench crashed.

## Sending and reviewing from the command line

`submissions.send`, `reviews.setup`, `reviews.queue` and `reviews.decide` are for a person alone, and the last two only for a reviewer. An agent with a terminal can type `./formbench cli` too, so these four ask you first:

- **The window is open:** it shows what would happen (the app and version, the counts by outcome, the name, where it goes) with Deny and one button to go on. The answer covers that one call. Without an answer in 90 seconds nothing happens.
- **No window:** the command line shows the same and wants a word typed (`send`, `change`, `load` or `sign`). It does so only on a real terminal, never in a pipe, a script or the agent dock.
- A request to the engine that carries only the page's cookie is refused. The window proves itself with its key.

This keeps an agent from sending by habit or by mistake. It is not a wall against a program that means harm: whatever runs as you can read your files and use your network, with or without FormBench.
