# The FormBench test stage

The Stage page (`/stage` in the window, Stage in the navigation) tests a Form app inside FormBench. It shows the app's own window in a frame, points at the control each parity row is about, notices when the person runs the command that row checks, and records what the person saw as a test result for that row. The grades in the parity release never change from here; results feed community verification as every other test session does.

## How a test goes

1. **Pick the app and the version.** The list is every Form app FormBench knows. The version starts as the installed one (from FormPortal's record), else the version the release last tested, and the app's own answer to `bench.hello` fills it in once the window connects, unless the person typed one.
2. **Not installed:** the card says so and offers one button, Install with FormPortal. FormBench never installs software. The button calls `stage.install {product, confirm: true}`, which opens `formai://app/<catalogue id>`; FormPortal opens that app's page, and the person installs it there. Then Start and open.
3. **Installed, not running:** Start and open calls `stage.open {product}`, which starts the app (its checkout beside FormBench first, with its window; else the engine bundled in the install, alone, by its recipe in `backend/app/stage/family_engines.json`, with the claim code or key its own shell would give it; an install with no such engine opens as its own app, and the card says why) and returns its window address and frame state. A port another program holds is named on the card and never framed; an install then starts its engine on a free port in 47300 to 47399. The card says Starting until the window answers.
4. **Running:** FormBench frames the window. An app whose engine refuses every frame (marked `frame: proxy` in its recipe: FormAnything, FormMark, FormMorpheus, FormPublisher, FormFabric, Form.md, FormNET, FormSocial) is framed through a loopback relay on a port in 47300 to 47399 that lets only FormBench's own window frame it; Open outside still uses the app's own address. If any other window refuses framing (`X-Frame-Options`, or a `frame-ancestors` policy that leaves FormBench out), answers an error, or is silent, the card says why and offers Open outside; the checks and recording still work beside the app's own window.
5. **Walk the checks.** The side panel lists the rows of the app's comparison (`comparisons.get`) that carry a probe. Each shows the steps and the expected result. Selecting a row points at its first target, else its first command, in the app; each target and command is a chip that points at that one. A target the app does not have in this version is crossed out with a plain sentence, and the row can still be recorded.
6. **Record.** Works, Partial, Broken, Missing or Skip, with a note. The first record opens a manual test session for that app and version (`sessions.start`, scoped to the probe rows; an open one is resumed), and each record is `sessions.record {session, row, observed, note}` keyed by the row id. When the app reported that the row's command ran, the note says so. Finishing a session stays on the Test page as before.

## Engine commands (`backend/app/engine/cmd_stage.py`)

| Command | Who | What |
| --- | --- | --- |
| `stage.apps` | visitor read | Every Form app: `installed` (version, channel, path) or null, `checkout`, `can_start`, `running`, `engine`, `window`, `started_by_formbench`, `run` (last lines, `mode` headless or window), `opens_here` and `why`, `strangers` (ports held by another program), `address` (the frame's, through the relay when the app refuses frames), `base` (that address without any secret, for Reload), `outside` (the app's own address), `claim`, `ready`, `frame` {state ok, unknown, refused, error or silent; reason; notes}, `ports`, `catalogue_id`, `link` |
| `stage.open {product}` | tester | Starts the app if it is not running (only from the window or the local command line), then returns the same record with `started`, `next`, and, for the window, the claim link the app printed |
| `stage.stop {product}` | tester, window or command line | Stops an app FormBench started; other apps are left alone. FormBench also stops them when it quits |
| `stage.install {product, confirm?}` | tester | Returns the `formai://app/<id>` link; opens it only for the window with `confirm` true |

`./formbench cli stage.apps` lists them from a checkout. Every stage command answers 403 on a hosted FormBench (`FB_LOCAL` off). `stage.apps` carries the claim link in `address` only for the local window and only for apps FormBench started; `stage.open` on an app that is already running starts nothing and returns its current address, with the claim once the app has printed it. Checkouts are found in `FB_FAMILY_ROOT` and, in a source run, beside this checkout; a launcher must be an executable file owned by you. Apps FormBench started are recorded and ended at the next start if FormBench was killed.

Where FormBench looks: running apps by their default loopback ports (the family list in `backend/app/stage/apps.py`); installs in FormPortal's record (`installed.json` in FormPortal's folder: `~/Library/Application Support/studio.formai.portal` on macOS, `%LOCALAPPDATA%\FormPortal` on Windows, `$XDG_DATA_HOME/formportal` on Linux, or `FORMPORTAL_ROOT`), then the usual install places; checkouts in the folder that holds FormBench's own checkout, or `FB_FAMILY_ROOT`.

## The bridge protocol (parent side)

The contract both sides build against; FormBench is the parent, the app the child.

- FormBench loads the window address with `#formbench=<nonce>` (a fresh 128-bit hex nonce per load; with a claim link already in the fragment it is `#claim=<code>&formbench=<nonce>`). The frame uses `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"` and `allow="clipboard-read; clipboard-write; fullscreen; autoplay"`, as FormDirector does.
- The app turns its bridge on only when that fragment is present, it is framed, and the first message's origin is a loopback origin (`http://127.0.0.1:<port>`, `http://localhost:<port>`, `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`); it removes the fragment without reloading and posts only to that origin.
- Requests: `{formbench: 1, id, method, params, nonce}`. Replies: `{formbench: 1, id, result}` or `{formbench: 1, id, error: {code, message}}`. Events: `{formbench: 1, event, data}`. FormBench accepts messages only from the frame's own window and origin.
- `bench.hello {nonce}` gives `{product, version, protocol: 1, targets}`. FormBench retries it every 600 ms for about nine seconds after the frame loads; no answer means the bridge is off and nothing is highlighted.
- `ui.targets {}` gives `[{id, command?, label, where}]`; FormBench shows `where` on the chips it can match.
- `ui.highlight {target | command, label}` gives `{shown: true, target}`; `{clear: true}` removes it. Error `-32003` means the control is not in this version.
- `command.ran {command, ok, via, at}` events mark every row whose probe lists that command as seen. Arguments are never sent.
- Error codes: -32601 unknown method, -32602 bad params, -32003 not available in this version.
- The app must allow framing by loopback origins: `frame-ancestors 'self' http://127.0.0.1:* http://localhost:* tauri://localhost http://tauri.localhost https://tauri.localhost`, and no `X-Frame-Options` that refuses it. FormBench's own window is served from `http://127.0.0.1:<FB_PORT>` in the desktop app and `http://localhost:5280` in development, both loopback.

## The licence split

The stage's framing, app discovery and starting, the engine recipes and the relay are adapted from FormDirector 0.15.3 (`nodemode-dev/formdirector` at d566ea6), which is under the NodeAgentc Revenue-Limited License 1.0, not an open source licence. Those adapted files stay under it: `backend/app/stage/` and `frontend/src/modules/stage/`, each with that licence as `LICENSE` and a `README.md` saying so. FormBench's own engine commands for the stage (`backend/app/engine/cmd_stage.py`), this page and everything else in FormBench stay Apache-2.0. `NOTICE.md` has the rows.

## What the owner must do

- **Decide the licence of the built window and engine.** The Stage module is compiled into the window bundle and the stage package into the frozen engine, so a FormBench release ships FormDirector-licensed code inside an Apache-2.0 app. Either accept that (NOTICE.md says which parts carry which licence, and the release notes should too), or keep the stage out of public builds until FormBench and FormDirector agree.
- **Add the FormDirector licence text to `THIRD-PARTY-NOTICES.txt`** through `setup/notices.py`, so the installers carry it.
- **Each Form app must answer the bridge** (FormLit first) and allow framing by loopback origins, and its comparison rows need probes with `targets` that match its `data-formext-target` ids for highlights to land.
- **Installed apps:** FormBench starts an install's bundled engine alone and frames the page it serves, as FormDirector 0.15.3 does; FormMCP, FormPortal, FormSkills and FormTray draw their windows inside the app and open only as their own apps. A new app, or a shell that changes how it starts its engine, needs its entry in `backend/app/stage/family_engines.json` updated (from FormDirector's).
- **FormPublisher** uses FormBench's own default ports (5280, 8280); FormBench ignores those ports for it, so it cannot be staged until one of them moves.
