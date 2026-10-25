<p align="center">
  <img src="assets/formranker_icon.png" alt="FormRanker logo" width="160" />
</p>

<h1 align="center">FormRanker</h1>

<p align="center"><b>Parity, testing & feedback for the Form app family, in one desktop app on your own computer.</b></p>

<p align="center">
  <img src="https://img.shields.io/badge/version-v0.9.2-f97316" alt="version v0.9.2" />
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 20.19+" />
  <img src="https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white" alt="Python 3" />
  <img src="https://img.shields.io/badge/license-Apache--2.0-555555" alt="license Apache-2.0" />
</p>

## What it is

FormRanker measures how close each Form desktop app is to the software it replaces & lets the people who test the apps say so. Every app has a comparison: capability rows graded Full, Partial or None for the Form app & for each rival measured beside it, with the score & the strongest rival on an overview. Testers run sessions & record what they see on the current release, propose grade changes w/ evidence, file bugs, features & ideas, vote & comment; maintainers accept or reject. It is local and single-user: the desktop app keeps everything on this computer and signs its owner in by itself, with no account to make.

**Stack:** Python FastAPI engine w/ SQLAlchemy & Alembic · vanilla TypeScript & Vite window · **Scale:** 76 engine commands, 23 parity comparisons in `data/parity/` (Parity Tracker v5.16)

## Highlights

- **One command registry** every action is an engine command (`@command` in `backend/app/engine/cmd_*.py`), discovered at boot, so the window, the command line & agents call the same thing
- **Official grades stay official** verified tester results show beside the grades & never change them; a grade moves only through an accepted proposal, & every change keeps its reason in the row history
- **Agent ready** `./formranker mcp`, or `formranker mcp` on the installed app, serves the commands as MCP tools over stdio for Claude Code, Codex, Cursor & formMCP, acting as the local owner
- **Local owner** with `FR_LOCAL` on (everywhere but `FR_ENV=production`) the engine keeps one owner account (`FR_OWNER_HANDLE`, default `owner`) & signs the window in as it on the first page; a production web deployment keeps sign-in, where a signed-out caller gets 401 for everything but `system.info`, `settings.get` & `account.me`
- **GitHub issues** reports connect to GitHub issues in an app's repository through a GitHub App, when one is configured (`backend/app/tickets/github.py`)
- **Modules, not edits** backend modules register commands, hooks & routes; frontend modules register views & panels (`.docs/wiki/Contracts.md`)

## Quick Start

### Requirements

Node 20.19 or newer & Python 3. Everything else is installed by the scripts below.

### macOS & Linux

```shell
chmod +x formranker formranker_oc_install
./formranker_oc_install   # the engine's venv & the window's packages
./formranker              # the engine & the window together
```

### Windows

```shell
formranker_oc_install.bat
formranker.bat
```

### Commands

```shell
./formranker build        # production build of the window into frontend/dist
./formranker serve        # serve the built window from the engine
./formranker cli list     # every engine command from the terminal
./formranker import       # import a parity tracker (default data/legacy/...-v5.16.html, or file=PATH) into data/parity/*.json
./formranker tracker      # write the parity tracker HTML from FormRanker's grades (into exports/ in the data folder, or out=PATH)
./formranker mcp          # MCP server over stdio, as the local owner (.mcp.json runs it for Claude Code)
./formranker doctor       # toolchain, installs & ports
```

### The desktop app

FormRanker is a desktop app: a Tauri 2 shell that starts the engine, frozen with PyInstaller, on a free loopback port and opens its window from the files inside the app. Nothing listens beyond 127.0.0.1, the data lives in the app's own folder (`~/.local/share/ai.nodemode.formranker`, `~/Library/Application Support/ai.nodemode.formranker`, `%APPDATA%\ai.nodemode.formranker`), and the engine stops when the app quits.

```shell
./formranker install-desktop   # PyInstaller on top of ./formranker install; Rust is checked
./formranker desktop build     # same as ./build_app: deb and AppImage on Linux, app and dmg on macOS
./formranker desktop           # run it from source once it has been built
```

On Windows, `build_app.bat` makes the MSI and NSIS installers. Releases are built by formcompiler with `./build_app` and `build_app.bat`.

### Ports

| Service | URL | Notes |
|---|---|---|
| Window | http://127.0.0.1:5280/ranker/ | Vite dev server, `server.host` false, proxies `/ranker/api`, `/ranker/mcp` & the event socket to the engine |
| Window preview | http://127.0.0.1:5281/ranker/ | `npm run preview` |
| Engine | http://127.0.0.1:8280 | FastAPI/uvicorn; also serves the built window (`./formranker serve`) |
| Desktop app | http://127.0.0.1:(free port)/ | the engine inside the app, on a port chosen at each start, with no `/ranker` base path |

## Configuration

The engine reads `FR_*` variables: `FR_HOST`, `FR_PORT`, `FR_DATA_DIR`, `FR_DATABASE_URL`, `FR_BASE_PATH`, `FR_PUBLIC_URL`, the cookie & session settings, `FR_DEV_LOGIN`, `FR_OPEN_READ`, & the GitHub sign-in & GitHub App settings (`FR_GITHUB_*`). `backend/app/core` holds the defaults.

## Repository

| Path | What it is |
|---|---|
| `src-tauri/` | the desktop shell: starts the engine, shows the start-up screen, stops the engine on quit |
| `build_app`, `build_app.bat` | the desktop build: window, frozen engine (`backend/desktop_engine.py`), bundles |
| `backend/app/engine/` | the command registry, discovery, hooks, settings & targets |
| `backend/app/{parity,testing,reports,social,tickets,auth}/` | the domains the commands work on |
| `frontend/src/modules/` | views: parity, testing, reports, social, accounts, system |
| `data/` | the registry of apps & the parity grades, imported from Parity Tracker v5.16 (23 comparisons, 26 products); `data/legacy/` the trackers they came from (v5.16, and the archived v3.1) and FormPortal's product list |
| `design/` | the family's tokens & icon set |
| `.docs/wiki/Contracts.md` | the seams & laws every module builds against |
| `.docs/wiki/Desktop.md` | the desktop app: build, data folder, no sign-in, MCP |
| `.docs/wiki/Parity-Data.md` | importing a parity tracker & writing it back out |

Agents: `CLAUDE.md`. Planning documents (DEV_PLAN, BUILD_NOTES) ship in the planning sidecar, not in this tree.

## License

Apache-2.0. Copyright 2026 NodeAgentc, Inc. See `LICENSE` & `NOTICE.md`.
