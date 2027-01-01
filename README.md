<p align="center">
  <img src="assets/app-icon/formbench-256.png" width="128" height="128" alt="FormBench icon: the Form family mark">
</p>

<h1 align="center">FormBench</h1>

<p align="center">
  <b>Parity and testing; grade every Form app against the software it replaces.</b><br>
  Graded comparisons, tester sessions, reports and rankings,<br>
  in one desktop app with no account. Local, and yours.
</p>

<p align="center">
  <img alt="version 0.17.1" src="https://img.shields.io/badge/version-0.17.1-eef0f4?style=flat-square"> <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24C8DB?style=flat-square&logo=tauri&logoColor=white"> <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-engine-009688?style=flat-square"> <img alt="macOS, Windows, Linux, Android" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux%20%C2%B7%20Android-native-2f7bf5?style=flat-square"> <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-3a3a3a?style=flat-square"> <img alt="Status: pre-1.0" src="https://img.shields.io/badge/status-pre--1.0-d69e2e?style=flat-square">
</p>

<p align="center">
  <a href="https://formai.tools/formbench/"><b>Download FormBench on formai.tools</b></a> · <a href="#run-it-from-source">Run it from source</a>
</p>

<p align="center">
  <img src="docs/images/formbench-hero.png" alt="FormLit against Lightroom Classic: parity at 84.0% and Beyond at 50.0% side by side, with a bar of grades each for FormLit, Lightroom Classic, LightCraft, darktable and RawTherapee" width="100%">
  <br>
  <sub>FormLit against Lightroom Classic, graded row by row, with the open rivals on the same rows.</sub>
</p>

<p align="center">
  <a href="#features">Features</a> · <a href="#everything-in-the-box">In the box</a> · <a href="#built-for-agents">Agents</a> · <a href="#under-the-hood">Under the hood</a> · <a href="#download">Download</a> · <a href="#run-it-from-source">Run from source</a>
</p>

<table>
  <tr>
    <td width="25%" valign="top"><h3>Graded parity</h3>Every app has a comparison of capability rows graded Full, Partial or Missing, for the Form app, the product it is used instead of and each open rival. What that product lacks has a grade of its own, Beyond.</td>
    <td width="25%" valign="top"><h3>Official stays official</h3>Tester results show beside the grades and never change them. A grade moves only through an accepted proposal.</td>
    <td width="25%" valign="top"><h3>Local and single-user</h3>Everything stays on this computer until you send it yourself. The desktop app signs its owner in by itself, as a tester, so there is no account to make.</td>
    <td width="25%" valign="top"><h3>Agent-ready</h3>The window, the command line and an MCP server call the same engine commands, so an agent can test and report too.</td>
  </tr>
</table>

## Features

<table>
  <tr>
    <td colspan="2" valign="top"><img src="docs/images/formbench-stage.jpg" alt="FormLit open inside FormBench: a ring around the star rating, a card that says Select a photo and click the third star, and the five steps of the check in the dock on the right" width="100%"><br><sub>FormLit inside FormBench, at step 2 of a check.</sub><h3>Guided benchmark</h3>Open an app on the Stage and press Start guided benchmark. A guide opens the menus and windows each check needs in the real app, rings the control, and goes on when you have used it. Say what you saw, add a note, a suggestion and a picture, and go on to the next check. Walk everything, or only what is Full, Partial or Missing today.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/formbench-rankings.png" alt="The Rankings table: each Form app with the product it is used instead of, its parity, its Beyond grade, its gaps, its rank among open rivals and the version graded" width="100%"><br><sub>Each app against the product it is used instead of, with the version that was graded.</sub><h3>Rankings</h3>Switch the table between official parity, what testers saw, satisfaction, momentum and open bugs.</td>
    <td width="50%" valign="top"><img src="docs/images/formbench-testing.png" alt="The Test an app page: a table of every Form app with its parity, its release, its number of checks, your last test, and buttons for the stage and the checklist" width="100%"><br><sub>Pick an app, on the stage or as a checklist.</sub><h3>Community testing</h3>Testers run a session against a release and record what they see. Submit a finished one to <a href="https://formai.tools/benchmarks/">formai.tools/benchmarks</a>, or save it as a file and drop it there: it shows as awaiting review, and it is Verified once nodemode-ai or gbarnai has reviewed it. Link your GitHub account if you want your name on it to be a checked one; only the GitHub name and account number are kept.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/images/formbench-session.png" alt="A test session of FormLit 0.64.2 at 33 of 101 capabilities checked, each row with Works, Partial, Broken, Missing and Skip; one row has a note and a suggestion" width="100%"><br><sub>A session in progress: 33 of 101 capabilities checked.</sub><h3>Walk the list</h3>Choose everything, some grades or some categories. Mark each capability Works, Partial, Broken, Missing or Skip, with keys for speed, a note for the evidence and a suggestion for what should be better.</td>
    <td width="50%" valign="top"><h3>Reports, proposals and polls</h3>File bugs, features and ideas, vote, comment and confirm what you can reproduce. Propose a grade change with evidence; maintainers accept or reject it, and every change keeps its reason in the row history.</td>
  </tr>
</table>

## Everything in the box

<table>
  <tr>
    <td width="33%" valign="top"><h4>284 products, 47 comparisons</h4>Form apps · the paid products they replace, such as Illustrator and Lightroom Classic · their open-source and freeware rivals</td>
    <td width="33%" valign="top"><h4>Community</h4>Test sessions · reports · grade proposals · votes · comments · polls · follows · notifications · leaderboards</td>
    <td width="33%" valign="top"><h4>Formats</h4>Opens: formai-parity release JSON, Parity Tracker HTML (v3.1, v5.x, retired) · Saves: formai-parity proposals, Parity Tracker HTML</td>
  </tr>
</table>

## Built for agents

Three buttons in the top bar open the agent dock: Claude Code, a chat with Claude, and a terminal. Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama are under More agents, which also installs a missing one. They are already connected to FormBench. Ask for "test FormLit, the missing features only": the agent opens the app on the Stage, tries each check, records an outcome, a note and a suggestion, and finishes the session. You look at it and submit it. Nothing in the dock starts by itself, and an agent runs as you.

98 commands in one registry; the window, the command line and the MCP server call the same ones. An outside agent on the MCP server works as a tester, not as the owner: each change it asks for is approved or declined in the FormBench window, and it cannot send or review a benchmark, link a GitHub account, mint or revoke tokens, change passkeys or roles, delete, or run admin and maintainer commands. Sending or reviewing from the command line asks in the window too.

```sh
./formbench cli list                                 # every engine command
./formbench cli rankings.get                         # the official parity board
./formbench cli sessions.start product=ID --as owner   # open a test session
./formbench mcp                                      # MCP server on stdio for Claude Code, Codex and Cursor
```

`.mcp.json` is already wired in this repo and runs `./formbench mcp`. On the installed app the same server starts with `formbench mcp`. The skill [`formbench-test`](.claude/skills/formbench-test/SKILL.md) teaches an agent the whole run, and [`agents/manifest.json`](agents/manifest.json) lists what FormBench offers. More in [`Agents`](.docs/wiki/Agents.md) and [`AGENTS.md`](AGENTS.md).

## Under the hood

- **One registry:** every action is an engine command (`@command` in `backend/app/engine/cmd_*.py`), discovered at boot.
- **Engine:** Python FastAPI with SQLAlchemy; modules register commands, hooks and routes.
- **Window:** vanilla TypeScript and Vite, with views for parity, testing, reports, social, accounts and system.
- **Desktop:** a Tauri 2 shell starts the engine, frozen with PyInstaller, on a free loopback port. Nothing listens beyond 127.0.0.1.
- **Parity data:** the formai-parity release 2026.12.30 (4,505 capability rows over 47 comparisons, 15,472 of their grades seen in the running app) ships in `data/release/`; newer releases come from formai.tools, checked by SHA-256, and `parity.verify_import` reports 0 score mismatches against the release.
- **Tested:** the engine's tests in `backend/tests/` and a browser check of the window, run in CI.

## Download

| Platform | Download | Release |
|---|---|---|
| macOS | [Download FormBench for macOS](https://formai.tools/get/formbench/macos) | [FormBench releases](https://github.com/nodemode-dev/formbench/releases) |
| Windows | [Download FormBench for Windows](https://formai.tools/get/formbench/windows) | [FormBench releases](https://github.com/nodemode-dev/formbench/releases) |
| Linux | [Download FormBench for Linux](https://formai.tools/get/formbench/linux) | [FormBench releases](https://github.com/nodemode-dev/formbench/releases) |

All FormBench builds are compiled by [FormCompiler](https://github.com/nodemode-dev/formcompiler) from this repo's source.

### Android

FormBench for Android (Android 14 or newer, 64-bit Arm) is the same window, engine and grades on tablets, Samsung DeX, Chromebooks and phones. The app you test opens beside FormBench, in split screen where the device allows it, and the checks stay in FormBench. The agent dock, the MCP server and reviewing stay on the desktop. `setup/build_android` builds `release-dist/formbench-<version>-android-arm64.apk`; see [`Android`](.docs/wiki/Android.md) and [`android/README.md`](android/README.md).

## Run it from source

Prefer it in your browser, or want to contribute? Run the web UI straight from this repo.

**Requires:** Node 20.19 or newer and Python 3.

```sh
git clone git@github.com:nodemode-dev/formbench.git
cd formbench
./formbench_oc_install   # the engine's venv and the window's packages
./formbench              # open the claim link the engine prints (http://127.0.0.1:5280/bench/#claim=...)
```

`./formbench desktop` opens the desktop window instead (run `./formbench install-desktop` first; Rust is required). Desktop data lives in the `ai.nodemode.formbench` app folder.

```bat
formbench_oc_install.bat
formbench.bat
```

| Service | URL | Notes |
|---|---|---|
| Window | http://127.0.0.1:5280/bench/ | Vite dev server, proxies the engine |
| Engine | http://127.0.0.1:8280 | FastAPI; `./formbench serve` also serves the built window under `/bench` (the old `/ranker` path redirects there) |

Other commands: `./formbench build`, `./formbench cli parity.release.refresh` (load the newest parity release and the apps' current versions from formai.tools), `./formbench migrate` (add missing tables and columns to an older database; the engine also does this on every start), `./formbench doctor`. `./formbench import` and `./formbench tracker` still read and write the retired Parity Tracker HTML.

| Variable | Purpose |
|---|---|
| `FB_PORT`, `FB_HOST` | where the engine listens |
| `FB_DATA_DIR` | where the database, uploads and downloaded parity releases live |
| `FB_LOCAL` | keep one local owner signed in (on everywhere but `FB_ENV=production`) |
| `FB_OWNER_HANDLE` | the local owner's handle, default `owner` |
| `FB_PARITY_URL` | where to look for new parity releases, default `https://formai.tools/benchmarks/data/latest.json` |
| `FB_SITE_URL` | the site benchmarks are submitted to, default `https://formai.tools` |

The old `FR_` names are still read for one release when the `FB_` name is not set.

Moving a web deployment from `/ranker` to `/bench`: update the GitHub OAuth app's callback URL to `<public url>/bench/api/auth/github/callback` and the GitHub webhook URL to `<public url>/bench/api/hooks/github`. GitHub does not follow redirects for webhooks, so `/ranker/api/hooks/...` is answered in place for one release instead of redirected; every other `/ranker` path answers 308 to the same path under `/bench`.

> [!IMPORTANT]
> **Status:** pre-1.0. The GitHub issue link needs a GitHub App to be configured.

**Contributing:** branch from `main`, keep changes to source here, and leave packaging and releases to FormCompiler. See [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md); security problems go through [`SECURITY.md`](SECURITY.md).

## Repository

| Path | What it is |
|---|---|
| `src-tauri/` | the desktop shell: starts the engine and stops it on quit |
| `backend/app/engine/` | the command registry, discovery, hooks and settings |
| `backend/app/{parity,testing,reports,social,tickets,auth}/` | the domains the commands work on |
| `frontend/src/modules/` | the window's views |
| `data/` | `data/release/` holds the bundled formai-parity release; `registry.json`, `parity/` and `legacy/` hold the retired tracker data |
| `design/` | the family's tokens and icon set |

Docs: [`.docs/wiki`](.docs/wiki) · What changed: [`CHANGELOG.md`](CHANGELOG.md) · Agents: [`CLAUDE.md`](CLAUDE.md)

<br>

---

## Maintainers

| Maintainer | Role |
|---|---|
| [@nodemode-ai](https://github.com/nodemode-ai) | Owner |
| [@gbarnai](https://github.com/gbarnai) | Co-owner |

Code owners are set in [`.github/CODEOWNERS`](.github/CODEOWNERS).

## License

FormBench is licensed under the Apache License 2.0 ([`LICENSE`](LICENSE), SPDX `Apache-2.0`). Copyright 2026 NodeAgentc, Inc. Third-party notices: [`NOTICE.md`](NOTICE.md) (what each component is and why) and [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) (their full licence texts).

One exception: the test stage's code adapted from FormDirector, in [`backend/app/stage/`](backend/app/stage/) and [`frontend/src/modules/stage/`](frontend/src/modules/stage/), stays under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0 (source-available, not open source), and the built app contains it. [`NOTICE.md`](NOTICE.md) lists those files, and the licence text is in each of those folders and in `THIRD-PARTY-NOTICES.txt`.

<sub>Adobe Illustrator, Lightroom Classic, darktable and the other products named in the comparisons are trademarks of their respective owners. FormBench is an independent project and is not affiliated with or endorsed by them.</sub>
