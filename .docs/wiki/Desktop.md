# The desktop app

FormBench ships as a desktop app. The shell (`src-tauri/`, Tauri 2) starts the engine, frozen with PyInstaller into one program, on the first free loopback port from 47280 to 47299 (any other free one when all are taken), and opens the window the engine serves from the files inside the app. There is no browser to open, no `/bench` base path, and nothing listens beyond 127.0.0.1.

The port matters to what the window remembers by itself (theme, folded sidebar, the dock's place): a webview keeps that per address, so a new port at each start would lose it.

While it starts, a small card with the icon and a bar stands in the middle of the screen, as in the other Form apps. The window opens unseen behind it and is shown when its first page is drawn, after 2.6 seconds at the earliest, so nobody looks at an empty window. If the page never says it is ready, the window is shown after 20 seconds anyway.

FormBench for Android is the same engine and window in an app of its own; see `Android.md`.

## Build

| Command | What it does |
| --- | --- |
| `./formbench install-desktop` | PyInstaller into the engine's venv (`backend/requirements_desktop.txt`); checks Rust |
| `./formbench desktop build` or `./build_app` | the window into `frontend/dist-desktop` (`FB_WINDOW_BASE=/`, `FB_WINDOW_OUT=dist-desktop`), the engine into `src-tauri/binaries/formbench-engine-<target triple>`, then the bundles: deb and AppImage on Linux, app and dmg on macOS |
| `build_app.bat` | the same on Windows, with MSI and NSIS installers |
| `./formbench desktop` | runs the shell from source with `tauri dev`, once a build has made the engine and the window |

Releases are built by formcompiler (`nodemode-dev/formcompiler`, `apps/formbench.json`) with the same two scripts.

## Where things are

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Data (database, uploads, key, `engine.log`) | `~/.local/share/ai.nodemode.formbench` | `~/Library/Application Support/ai.nodemode.formbench` | `%APPDATA%\ai.nodemode.formbench` |

The registry and the parity grades in `data/` ship inside the app, read-only.

After an update, the engine brings an older database up to date on its first start: it adds any table, column or index the new version needs and keeps everything already there. It never removes or changes what it finds. `./formbench migrate` in a checkout does the same step on its own and prints what it added. The web build (`./formbench build` and `serve`, under `/bench`) is unchanged and keeps using `frontend/dist`.

## No sign-in

The desktop app is single-user. On its first start the engine makes one owner account (handle `owner`, the computer's user name as its display name, the tester role), and the first page the window loads signs it in with an ordinary session. The usual protections stay: commands need the window's header, cross-site requests are refused, and the cookie is same-site. Sign out is hidden, since the next page would sign the owner in again. `FB_LOCAL` turns this on everywhere but `FB_ENV=production`; `FB_OWNER_HANDLE` names the account.

Being the owner of a copy does not make anyone a reviewer or an admin. The owner can do everything a tester can, plus what concerns only this computer: save and send their own benchmarks, change the state of a report, start a poll and look for new grades. Moderation and Admin appear only after `reviews.setup` (Preferences, Account, **I review benchmarks for FormAI**) has signed a request with the reviewer's SSH key and formai.tools has accepted it. FormBench stores the key's fingerprint, not the key, and checks at every start that the same key is still there; without it the account goes back to tester. An owner that an older version had made an admin goes back to tester at the first start.

## MCP

`formbench mcp` on the installed app (or `formbench-engine mcp`, or `./formbench mcp` in a checkout) serves FormBench's commands as MCP tools over stdio, with the same database as the window. `run mcp` and `--mcp` do the same on the installed app, as in every Form app, and `formbench run mcp --check` prints the app, its version and the number of tools as one line of JSON without starting anything. The agent works under the local owner's account but as a tester with the read, test and report scopes: admin and maintainer commands are hidden and refused, minting or revoking tokens, changing passkeys or roles and deleting comments are refused, and every other change waits for the person to answer in the window (deny, allow once, or always allow that action, 90 s). The engine writes an agent key and its port to `agent/` in the data folder (0600) so the MCP process can ask; with no window open, changes are refused and reading still works. It needs no settings: the engine finds its data folder and the data shipped in the app by itself. formMCP reaches a checkout through `./formbench mcp`; reaching an install through FormPortal waits on the family's launcher field (family plan, Q9). A change that the person allowed runs in the engine behind the window, so it shows there at once. What agents may do, the agent dock and the `formbench-test` skill are in `Agents.md`.

## When it does not start

The start-up screen says why and names `engine.log` in the data folder. The engine starts with strict imports, so a module the frozen build left out is reported there instead of a FormBench with missing commands.
