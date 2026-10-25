# The desktop app

FormRanker ships as a desktop app. The shell (`src-tauri/`, Tauri 2) starts the engine, frozen with PyInstaller into one program, on a free loopback port, and opens the window the engine serves from the files inside the app. There is no browser to open, no `/ranker` base path, and nothing listens beyond 127.0.0.1.

## Build

| Command | What it does |
| --- | --- |
| `./formranker install-desktop` | PyInstaller into the engine's venv (`backend/requirements_desktop.txt`); checks Rust |
| `./formranker desktop build` or `./build_app` | the window into `frontend/dist-desktop` (`FR_WINDOW_BASE=/`), the engine into `src-tauri/binaries/formranker-engine-<target triple>`, then the bundles: deb and AppImage on Linux, app and dmg on macOS |
| `build_app.bat` | the same on Windows, with MSI and NSIS installers |
| `./formranker desktop` | runs the shell from source with `tauri dev`, once a build has made the engine and the window |

Releases are built by formcompiler (`nodemode-ai/formcompiler`, `apps/formranker.json`) with the same two scripts.

## Where things are

| | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Data (database, uploads, key, `engine.log`) | `~/.local/share/ai.nodemode.formranker` | `~/Library/Application Support/ai.nodemode.formranker` | `%APPDATA%\ai.nodemode.formranker` |

The registry and the parity grades in `data/` ship inside the app, read-only. The web build (`./formranker build` and `serve`, under `/ranker`) is unchanged and keeps using `frontend/dist`.

## When it does not start

The start-up screen says why and names `engine.log` in the data folder. The engine starts with strict imports, so a module the frozen build left out is reported there instead of a FormRanker with missing commands.
