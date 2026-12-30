# HASHOUT_LOG · src-tauri · FormBench

Living log of all comment content, explainers and rationale for the desktop shell. Source files stay comment-free; everything they would have said lives here.

Current build version: v0.16.0
Last updated: 2026-12-30 · 0.16.0, the fixed port; 2026-12-30 · 0.15.1, outside links; 2026-12-30 · 0.15.0; 2026-12-18 · FB_ names for the engine; 2026-10-25 · the desktop shell

---

## The same address at every start · v0.16.0 (src/main.rs PORTS, free_port) {#fixed-port}

- A webview keeps `localStorage` per address, and the port is part of it. With a random port each start was a new address, so the theme, the folded sidebar and the dock's place were forgotten, and `prepaint.js` had nothing to read.
- 47280 to 47299 is FormBench's own small range. When another program holds the first, the next one is used and the window looks new once.
- The single instance plugin keeps a second FormBench from taking the next port.
- `menu.rs`: View has Claude Code, Chat with Claude and New Terminal beside Toggle Agent Dock. They are window commands, like the rest.

## Outside links go to the system's browser · v0.15.1 (src/main.rs goes_outside, open_window; src/menu.rs open_outside, build) {#outside-links}

- A link with `target="_blank"` asks the webview for a new window. With no handler the answer depends on the system: nothing, or a bare window without an address bar. `on_new_window` now always answers Deny and hands `http`, `https` and `mailto` addresses to `open`, `xdg-open` or the Windows protocol handler. Any other scheme is dropped.
- "About FormBench" in the Mac's menu is a window command like the others. The native panel could not hold the licences.
- Run on Linux with a stand-in `xdg-open`: three icons pressed, three addresses received, one window. The Mac's code was type-checked for `aarch64-apple-darwin`, not run.

## Three ways to start the MCP server · _unreleased (src/main.rs mcp_options, serve_mcp, main; ../formbench.bat desktopbuild, mcp) {#mcp-launch}

- The family's launch contract (formcompiler's `docs/REGISTRY.md`) says `run mcp`, `mcp` and `--mcp` all start it. Only `mcp` did: with the other two the shell opened a window, and an MCP client waited for an answer that never came. What follows the words, such as `--check`, is handed on to the engine.
- `args_os` with a lossy reading, because `args` panics on a word that is not Unicode, and now every word is read.
- `formbench.bat desktop build` called `build_app.bat` without its arguments, so `--no-install` and `--config` were lost on Windows alone. `shift` does not change `%*`, so the words are named, `%3` to `%9`. It was read, not run: there was no Windows here.

## View, Toggle Agent Dock · _unreleased (src/menu.rs) {#agent-dock}

- The Mac menu has the entry with `Cmd+J` and sends `agent-dock` to the window like every other entry. On Windows and Linux the window's own menu bar has it.

## Camera, microphone and screen on the Stage: read, not changed · _unreleased {#stage-capture}

The Stage now lets a framed app ask for these (`frontend/src/modules/stage/HASHOUT_LOG.md#capture`). What the shell does with the question, read from this crate and from wry 0.57.1, the version in `Cargo.lock`; none of it was run:

- **macOS.** `entitlements.plist` has neither `com.apple.security.device.camera` nor `com.apple.security.device.audio-input`, and there is no `Info.plist` with `NSCameraUsageDescription` and `NSMicrophoneUsageDescription`, so macOS refuses the packaged app the camera and the microphone. FormREC's own shell has all four.
- Adding them alone would be wrong. With no permission handler set, wry answers WebKit's question with Grant (`request_media_capture_permission`), so after macOS had asked once for FormBench, every framed app would get the camera without a question. The four entries and a handler that answers Default for camera and microphone (WebKit then asks for each page) belong together, tried on a Mac.
- **Windows.** Without a handler wry leaves WebView2's own question in place, which asks the person.
- **Linux.** Without a handler wry leaves WebKitGTK's default, which refuses.
- `on_navigation`, `capabilities/` and the CSP in `tauri.conf.json` (which is for the start-up page) do not touch this.

## blob: addresses and frames inside a framed app need nothing here · _unreleased {#stage-blob}

- FormDirector 0.16.0's `stays_home` guard cancelled every `blob:` navigation, so a framed app's downloads and blob previews did nothing until it passed a `blob:` address whose inner address it would pass. FormBench's shell has no `on_navigation` guard (see the next entry), so a `blob:` address is never cancelled here and nothing was changed in `src/main.rs`. The Stage's iframe already carries `allow-downloads` in its sandbox. Frames inside a framed app load through the relay, which `backend/app/stage/` now uses for FormAT, FormLedger and FormREC. If a guard is added, it must pass `blob:` when the address inside it would pass.

## Frames on the stage relay's ports need nothing here · _unreleased {#stage-relay}

- FormDirector 0.15.0 and 0.15.3 had to let frames through its `on_navigation` guard (`family_frames.rs`: the family ports, then the relay's 47300 to 47399), because wry calls that guard for iframes too on macOS and Linux. FormBench's shell sets no `on_navigation` handler on the `main` window, so nothing cancels a frame on any loopback port, the family's or the relay's; there is no allow-list to extend and no FormDirector-derived Rust in this crate. The `main` window loads the engine's own page (`WebviewUrl::External`), whose origin, `http://127.0.0.1:<port>`, is in the relay's `frame-ancestors`. If a navigation guard is ever added here, it must pass `http` loopback on the family ports and on 47300 to 47399, and that code, being FormDirector's, goes in its own file listed in `setup/notices.py` `ADAPTED` and `NOTICE.md`.

## The native macOS menu bar · _unreleased (src/menu.rs; src/main.rs main, open_window, desktop_os) {#menu}

- On macOS only, the app gets its own global menu: FormBench (About, Preferences... Cmd+,, Services, Hide, Hide Others, Show All, Quit), File, Edit (the standard roles, then Find), View (Home, Board, Rankings, Compare, Stage, Toggle Sidebar Cmd+Ctrl+S, a Theme submenu, Enter Full Screen), Data (Refresh Release, Open Benchmarks on formai.tools, Propose Change in Maintain), Window (set as the NSApp windows menu) and Help (set as the NSApp help menu). Windows and Linux get no native menu; the window draws its own bar there (`frontend/HASHOUT_LOG.md#menubar`).
- A custom item reaches the window as `fb:menu` through `eval` on the `main` window, only for ids in `WINDOW_COMMANDS`; the loopback page keeps no IPC permission. Open Benchmarks on formai.tools and FormBench on GitHub open the system browser from the shell. Before the main window exists (the splash) the items do nothing.
- `open_window` adds a second initialization script that sets `window.__FORMBENCH_OS` and `html[data-desktop]`, so the window knows its platform before it paints.
- Checked with `cargo check --target aarch64-apple-darwin` (clang as the C compiler) and `--target x86_64-pc-windows-msvc`; the Linux host build needs GTK, which this machine lacks.

## The engine is asked to stop before it is killed · _unreleased (src/main.rs start_engine, stop, STOP_LIMIT) {#graceful-stop}

- The engine starts with a piped stdin and `FB_STDIN_WATCH=1`. On quit `stop` closes that pipe; the engine reads end of file, stops the Form apps the test stage started and exits. Only if it is still running after 12 s does the shell kill it. Closing a pipe works the same on macOS, Linux and Windows, needs no signal crate and no new endpoint, and also fires if the shell itself crashes. Before this the shell sent SIGKILL at once and the stage's apps, started in their own sessions, outlived FormBench. The engine also records what it started and ends leftovers at its next start (`backend/app/stage/HASHOUT_LOG.md#stage-local`).

## FB_ names for the engine · _unreleased (src/main.rs start_engine) {#fb-names}

- The shell now hands the engine `FB_ENV`, `FB_HOST`, `FB_PORT`, `FB_BASE_PATH`, `FB_PUBLIC_URL`, `FB_DATA_DIR`, `FB_REPO_DATA_DIR`, `FB_STATIC_DIR`, `FB_PARENT_PID`, `FB_STRICT_IMPORTS` and `FB_WINDOW_KEY_STDOUT`. The engine reads `FB_` first, so an `FR_` value left in the person's environment can no longer override what the shell sets. The bundled parity release travels in the `data/` resource (`data/release/`) with the rest of the shipped data.

## Org-navi-map

```
src-tauri/
├── Cargo.toml            the shell crate: tauri 2 and the single-instance plugin, nothing else
├── build.rs              tauri-build
├── tauri.conf.json       identifier ai.nodemode.formbench; the engine as externalBin; data/, the desktop window, LICENSE, NOTICE.md and THIRD-PARTY-NOTICES.txt as resources
├── entitlements.plist    the macOS hardened runtime entitlements the frozen engine needs
├── capabilities/         no permissions: neither the start-up screen nor the engine's page calls the shell
├── splash/               the start-up screen (frontendDist), in FormBench's own ground and ink colours
├── icons/                generated by the Tauri CLI from assets/formbench_icon.png; icon.icns from assets/formbench_icon_macos.png
├── binaries/             (ignored) formbench-engine-<target triple>, written by build_app
├── src/main.rs           start, wait, open, stop
└── src/menu.rs           the native macOS menu bar; its items reach the window as fb:menu
```

## src/main.rs

### What happens at start
1. The `splash` window opens on `splash/index.html` at once, so the person sees FormBench immediately: the start-up screen is a separate page.
2. `boot` runs on a thread: a free loopback port from binding `127.0.0.1:0`, then the engine started with the `FR_*` variables below, then a wait for the port to accept a connection (at most 90 seconds, since a onefile PyInstaller program unpacks itself on its first start), then the window key: the engine prints `formbench-window-key: <key>` once on its standard output (`FR_WINDOW_KEY_STDOUT=1`); a reader thread takes that line and copies every other line into `engine.log`. The `main` window opens on `http://127.0.0.1:<port>/` with an initialization script that sets the key for that origin only, and the splash closes. No key within 10 seconds is a start failure, said on the splash.
3. If the engine exits or never answers, the start-up screen says so in place (`data-state=failed`, the reason and the path of `engine.log`), so a broken install is never a blank window.

### The engine's environment
| Variable | Value | Why |
| --- | --- | --- |
| `FR_ENV` | `desktop` | not `production`, so no `FR_SECRET_KEY` is required: the engine makes and keeps its own key in the data folder |
| `FR_HOST`, `FR_PORT` | `127.0.0.1`, the free port | loopback only; `desktop_engine.py` refuses any other host |
| `FR_BASE_PATH` | `/` | no `/ranker` prefix: the window is built for `/` (`FR_WINDOW_BASE=/`) |
| `FR_PUBLIC_URL` | `http://127.0.0.1:<port>` | links and the WebAuthn origin match the page |
| `FR_DATA_DIR` | the app's data folder | the database, uploads, the secret key and `engine.log` |
| `FR_REPO_DATA_DIR` | `<resources>/data` | the registry and parity grades shipped in the app (read-only) |
| `FR_STATIC_DIR` | `<resources>/window` | the window built into `frontend/dist-desktop` |
| `FR_PARENT_PID` | the shell's pid | turns on the engine's parent watch (below) |
| `FR_STRICT_IMPORTS` | `1` | a module missing from the frozen engine stops it at start, which the start-up screen reports, instead of a FormBench with commands silently absent |
| `FR_WINDOW_KEY_STDOUT` | `1` | the engine hands the window key to the shell on standard output and turns off `POST /api/window/key` |

### Stopping
- `RunEvent::Exit` kills the engine and waits for it.
- If the shell dies without that event, `desktop_engine.py` notices that its parent changed and exits within two seconds, so no engine is left listening.
- `CREATE_NO_WINDOW` (0x08000000) on Windows keeps a console from flashing up for the engine.

### One window
`tauri-plugin-single-instance` focuses the open window when FormBench is opened again, so two engines never share one database.

### `formbench mcp` · v0.8.0
`serve_mcp` runs before any window exists: the engine program with `mcp`, stdin, stdout and stderr inherited, and the app exits with the engine's code. So the installed app is its own MCP launcher, as formMCP's is; the engine finds its data folder and resources by itself (`backend/HASHOUT_LOG.md`, local first).

### Release profile: no stripping · v0.9.6 (Cargo.toml)
- The crate had no `[profile.release]`, and Cargo's default release profile strips debug info, which fails macOS builds (family owner rule, FAMILY_TEST_PLAN section 9). `[profile.release]` and `[profile.release.build-override]` now set `strip = false`, as formtxt, formwav, formcut, formencoder and formlit do (the build-override covers procedural macros on macOS 27). Ledger FB-170; F9 guards it. `cargo metadata --locked --offline` resolves.

### macOS entitlements for the frozen engine · v0.9.7 (tauri.conf.json, entitlements.plist)
- formcompiler signs the Mac app with the Developer ID identity, under the hardened runtime, and Tauri signs the engine sidecar with it. A onefile PyInstaller program unpacks its Python library and extension modules into a temporary folder at start and loads them; those files are not signed by the team, and libffi (ctypes) needs writable executable memory. Under the hardened runtime without entitlements the engine is killed at launch, and the start-up screen reports that the engine never answered.
- `entitlements.plist` grants `com.apple.security.cs.disable-library-validation` and `com.apple.security.cs.allow-unsigned-executable-memory`, the same two formpath carries. `bundle.macOS.entitlements` names it and `hardenedRuntime` is set to `true` explicitly (Tauri's default).
- No network entitlements: the app is not sandboxed (no `com.apple.security.app-sandbox`), so the engine's loopback port and the window's connection to it need none.
- `signingIdentity` stays `-` for local and unsigned builds; `APPLE_SIGNING_IDENTITY` in the build environment overrides it.

### The Tauri CLI is pinned · v0.9.7 (build_app, build_app.bat, formbench)
- `build_app`, `build_app.bat` and `./formbench desktop` ran `npx --yes @tauri-apps/cli@2`, which takes whatever 2.x npm has that day, so two release runs of one commit could bundle with different CLIs. They now run `@tauri-apps/cli@2.12.3`. The frontend does not depend on the CLI (no `@tauri-apps/cli` in `frontend/package.json`), so this pin is the one place its version lives; move all five calls together.
- Both build scripts already pass every argument but `--no-install` on to `tauri build`, so formcompiler's `--config FILE` (`$FORMCOMPILER_CONFIG_ARG`, `%FORMCOMPILER_CONFIG_ARG%`) reaches the build when the registry adds it. `build_app.bat` splits its arguments with `for %%a in (%*)`, so a config path must hold no spaces, commas, semicolons or equals signs; formcompiler's `RUNNER_TEMP` path holds none.

### `FORMBENCH_ENGINE`
Points the shell at another engine program, for trying a newly frozen engine without bundling it.
