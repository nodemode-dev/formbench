# The FormBench test stage

The Stage page (`/stage` in the window, Stage in the navigation) tests a Form app inside FormBench. It shows the app's own window in a frame, points at the control each parity row is about, notices when the person runs the command that row checks, and records what the person saw as a test result for that row. The grades in the parity release never change from here; results stay on this computer as every other test session's do, until the person submits the finished session (`.docs/wiki/Benchmarks.md`).

## How a test goes

1. **Pick the app and the version.** The tab strip at the top holds the Form apps on this computer (installed, a checkout, or running) and the one being tested; several can be framed at once and one is shown, the others kept as they are. All Form apps at the end of the strip opens any Form app FormBench knows, installed or not. Under the tabs, the tools row shows the app's status dot, its own address, a Relay badge when it is framed through the relay, and Start, Reload, Open outside, Stop and Checks (which shows or hides the checks dock). The version under test sits at the top of the checks dock. It starts as the installed one (from FormPortal's record), else the version the release last tested, and what the running app says (its answer to `bench.hello`, or `version` in its `/api/health`) replaces it, unless the person typed one. The line under it says where the version comes from; when it is only the last graded one, it asks the person to check it.
2. **Not installed:** the card says so and offers one button, Install with FormPortal. FormBench never installs software. The button calls `stage.install {product, confirm: true}`, which opens `formai://app/<catalogue id>`; FormPortal opens that app's page, and the person installs it there. Then Start and open.
3. **Installed, not running:** Start and open calls `stage.open {product}`, which starts the app (its checkout beside FormBench first, with its window; else the engine bundled in the install, alone, by its recipe in `backend/app/stage/family_engines.json`, with the claim code or key its own shell would give it; an install with no such engine opens as its own app, and the card says why) and returns its window address and frame state. A port another program holds is named on the card and never framed; an install then starts its engine on a free port in 47300 to 47399. The card says Starting until the window answers.
4. **Running:** FormBench frames the window through its own loopback relay, on a port in 47300 to 47399, which lets only FormBench's window frame it and adds the guide (below); Open outside still uses the app's own address. An app whose engine refuses every frame is let in only when its recipe is marked `frame: proxy` (FormAnything, FormAT, FormFabric, FormLedger, FormMark, FormMorpheus, FormNET, FormPublisher, FormREC, FormSocial, Form.md). If any other window refuses framing (`X-Frame-Options`, or a `frame-ancestors` policy that leaves FormBench out), answers an error, or is silent, the card says why and offers Open outside; the checks and recording still work beside the app's own window.
5. **Walk the checks.** The checks dock on the right lists the rows of the app's comparison (`comparisons.get`) that carry a probe, one card each; a bar above them counts Works, Partial, Broken, Missing and Skip across the app's probes. Drag the dock's left edge to resize it (double-click for the usual width), or fold it to a narrow tab; both are kept. The open card shows the steps and the expected result. Selecting a row points at its first target, else its first command, in the app, if it is on screen. A row without a guide shows its targets and commands as chips that point at one each; one the app does not have in this version is crossed out with a plain sentence. Every row can be recorded, whatever the app answers.
6. **Record.** Works, Partial, Broken, Missing or Skip, with a note. The first record opens a manual test session for that app and version (`sessions.start`, scoped to the probe rows; an open one is resumed), and each record is `sessions.record {session, row, observed, note}` keyed by the row id. When the app reported that the row's command ran, the note says so. Finishing a session stays on the Test page as before.

## The guided benchmark

**Start guided benchmark** in the checks dock starts the app if it has to and takes the person through the checks one after the other, inside the real app.

- Each check shows its steps in the dock, and a ring and a card with the same step in the app's window. **Opens for you**: the guide opens the menu, panel, tab or window. **Your turn**: the person does it; FormBench goes on when it sees that they did (the ringed control was used, a named thing appeared, or the command ran), or when they press Next. **Look**: what to look at. Back, Next and Close are on the card and Back, Point again and Next in the dock; both do the same.
- The card can be dragged by its dots, or moved with the arrow keys when they have the focus. It takes no focus from the app and the app does not notice it.
- When an app asks something at its first start (a choice, a welcome, a tour), the card says "The app asks something first. Answer it, and the guide goes on by itself.", and it does. FormBench never answers for the person.
- A menu or a control the app has folded away at this width is opened where the app keeps it: its More menus button, or the folded group's own button in a ribbon. A control past the edge of the window makes the Stage lay the app out wider for that check.
- When a control is not there, the card and the dock say so and why (not in this version, not on screen, behind something, switched off). It points by itself as soon as the control is back. **Reload the app** starts the app's window afresh and the check from its first step. When a new check begins on the app's first screen and another one is open, FormBench does that by itself, once.
- The app is laid out at least 1180 px wide, the width its guides are checked at, and made smaller to fit the Stage. FormBench's own sidebar shows as icons while the guided benchmark runs.
- After the last step the dock asks what the person saw: Works, Partial, Broken, Missing, or Skip check, with a note and one picture (paste, drop or choose; it is kept as a PNG, JPEG or WebP of at most 1.5 MB). Recording moves to the next check without a result.
- **Say what you saw now** asks before the last step, and **Back to the steps** goes back.
- The box at the top jumps to any check. The list button beside it (**All checks**) goes back to the list, and **Continue guided benchmark** picks up at the first check without a result, also after FormBench was closed.
- **Finish** closes the session (`sessions.finish`). Then the screen to look at the benchmark and submit it opens in its place (the shared component `submitBenchmark`). Finishing sends nothing.
- A check whose row has no guide shows its written steps and expected result; an app that FormBench cannot show (FormMCP, FormPortal, FormSkills, FormTray), or that has no window (FormSlot), gets all its steps this way, with the app open on its own.

Each result keeps two facts beside the person's answer: `guided` (the guide pointed at something during this check) and `command_seen` (a command the row names ran after the person did something).

### A guide

`probe.guide` on a row: `{checked, version, steps: [{do, find, say, done?}]}`, 1 to 6 steps, the last a `look`. `do` is `open`, `act` or `look`. `find` is one of `{target}`, `{cmd}`, `{css}`, `{role, name}`, `{text}` or `{menu: [...]}`, with an optional `in`. `done` on an `act` step is `{command}`, `{used: true}` (the default), `{appears: locator}` or `{manual: true}`. An `open` step only ever opens something.

Check guides against a running app:

```bash
setup/guide_check.py ../formtxt guides.json --shots /tmp/shots
setup/guide_check.py formNET-0.14.1-linux-x64.AppImage guides.json
setup/guide_check.py "http://127.0.0.1:8210/#claim=CODE" comparison.json --rows r001,r014
```

It needs Google Chrome and Playwright for Node (`npm install -g playwright`), starts the engine of a checkout or of an installed package with an empty home folder, lets its window in by the app's recipe, stops it again, and prints which steps resolved and to what. `--help` lists the options.

## Engine commands (`backend/app/engine/cmd_stage.py`)

| Command | Who | What |
| --- | --- | --- |
| `stage.apps` | visitor read | Every Form app: `installed` (version, channel, path) or null, `checkout`, `can_start`, `running`, `engine`, `window`, `started_by_formbench`, `run` (last lines, `mode` headless or window), `opens_here` and `why`, `strangers` (ports held by another program), `version` (what the running app says, or its checkout's), `address` (the frame's, through the relay), `base` (that address without any secret, for Reload), `outside` (the app's own address), `claim`, `ready`, `frame` {state ok, unknown, refused, error or silent; reason; notes}, `ports`, `catalogue_id`, `link` |
| `stage.open {product}` | tester | Starts the app if it is not running (only from the window or the local command line), then returns the same record with `started`, `next`, and, for the window, the claim link the app printed |
| `stage.stop {product}` | tester, window or command line | Stops an app FormBench started; other apps are left alone. FormBench also stops them when it quits |
| `stage.install {product, confirm?}` | tester | Returns the `formai://app/<id>` link; opens it only for the window with `confirm` true |

`./formbench cli stage.apps` lists them from a checkout. Every stage command answers 403 on a hosted FormBench (`FB_LOCAL` off). `stage.apps` carries the claim link in `address` only for the local window and only for apps FormBench started; `stage.open` on an app that is already running starts nothing and returns its current address, with the claim once the app has printed it. Checkouts are found in `FB_FAMILY_ROOT` and, in a source run, beside this checkout; a launcher must be an executable file owned by you. Apps FormBench started are recorded and ended at the next start if FormBench was killed.

Where FormBench looks: running apps by their default loopback ports (the family list in `backend/app/stage/apps.py`); installs in FormPortal's record (`installed.json` in FormPortal's folder: `~/Library/Application Support/studio.formai.portal` on macOS, `%LOCALAPPDATA%\FormPortal` on Windows, `$XDG_DATA_HOME/formportal` on Linux, or `FORMPORTAL_ROOT`; on Linux an AppImage is mounted while its engine runs, or unpacked once into FormBench's data folder where it cannot be mounted), then the usual install places; checkouts in the folder that holds FormBench's own checkout, or `FB_FAMILY_ROOT`.

## The bridge protocol (parent side)

The contract both sides build against; FormBench is the parent, the app the child.

- FormBench loads the window address with `#formbench=<nonce>` (a fresh 128-bit hex nonce per load; with a claim link already in the fragment it is `#claim=<code>&formbench=<nonce>`), and gives the frame the same text as its window name, for an app that answers with a redirect to a fragment of its own. The guide takes both away before the app's own scripts run, so the app finds its address as its own shell writes it. An app with a bridge of its own is marked `own_bridge` in `backend/app/stage/family_engines.json` and finds the nonce in the fragment. The frame uses `sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"` and `allow="clipboard-read; clipboard-write; fullscreen; autoplay"`, as FormDirector does, and then `camera`, `microphone` and `display-capture`, each for the app's own loopback address alone (`camera http://127.0.0.1:47300`). That lets the app ask; the browser still asks the person, in FormBench's name. In the packaged macOS app they are not available yet (`src-tauri/HASHOUT_LOG.md#stage-capture`): press Open outside for a check that records.
- The app turns its bridge on only when that fragment is present, it is framed, and the first message's origin is a loopback origin (`http://127.0.0.1:<port>`, `http://localhost:<port>`, `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`); it removes the fragment without reloading and posts only to that origin.
- Requests: `{formbench: 1, id, method, params, nonce}`. Replies: `{formbench: 1, id, result}` or `{formbench: 1, id, error: {code, message}}`. Events: `{formbench: 1, event, data}`. FormBench accepts messages only from the frame's own window and origin.
- `bench.hello {nonce}` gives `{product, version, protocol: 1, targets}`. FormBench retries it every 600 ms for about nine seconds after the frame loads; no answer means the bridge is off and nothing is highlighted.
- `ui.targets {}` gives `[{id, command?, label, where}]`; FormBench shows `where` on the chips it can match.
- `ui.highlight {target | command, label}` gives `{shown: true, target}`; `{clear: true}` removes it. Error `-32003` means the control is not in this version.
- `command.ran {command, ok, via, at}` events mark every row whose probe lists that command as seen. Arguments are never sent.
- Error codes: -32601 unknown method, -32602 bad params, -32003 not available in this version.
- The guide (`backend/app/stage/guide.js`, served by the relay at `/__formbench/guide.js` and added to the page for FormBench's own frame) speaks the same protocol with the same nonce and origin checks, in every app, with or without a bridge of its own. It keeps the `guide.` methods to itself, so an app's bridge never sees them. An app with its own bridge is asked first for a `{target}` step (`ui.highlight`, then cleared), since it knows how to bring its own control on screen.
- `guide.hello {}` gives `{guide: 1, title}`. `guide.step {step, n, of, title, back?, wait?}` does an `open` step, shows the ring and the card, and gives `{shown: true, found, opened}` or `{shown: false, reason, kind, need}`, where `kind` is `missing`, `hidden`, `covered`, `page`, `asked`, `outside` or `disabled` and `need` is how many pixels an `outside` control is past the edge; `back` shows an `open` step again without doing it, `wait` is how long to look, in milliseconds. `guide.seen {}` marks the step as seen on the card. `guide.clear {}` takes the card away.
- Its events: `guide.done {n, how}` (used, appeared), `guide.acted {n}` (the person touched the app for the first time in this step), `guide.lost {n, reason}`, `guide.found {n}`, `guide.next {n}`, `guide.back {n}`, `guide.close {n}`, and `command.ran` for a pressed control that names its command. Only what a person does counts, never what a script in the page does.
- Commands the relay sees come as the live event `stage.ran {product, command, ok, via: "relay", at}`. A window also sends commands by itself, so one counts only after `guide.acted`.
- The app must allow framing by loopback origins: `frame-ancestors 'self' http://127.0.0.1:* http://localhost:* tauri://localhost http://tauri.localhost https://tauri.localhost`, and no `X-Frame-Options` that refuses it. FormBench's own window is served from `http://127.0.0.1:<FB_PORT>` in the desktop app and `http://localhost:5280` in development, both loopback.

## The licence split

The stage's framing, app discovery and starting, the engine recipes and the relay are adapted from FormDirector 0.16.0 (`nodemode-dev/formdirector` at 3878b27), which is under the NodeAgentc Revenue-Limited License 1.0, not an open source licence. Those adapted files stay under it: `backend/app/stage/` and `frontend/src/modules/stage/`, each with that licence as `LICENSE` and a `README.md` saying so. FormBench's own engine commands for the stage (`backend/app/engine/cmd_stage.py`), this page and everything else in FormBench stay Apache-2.0. `NOTICE.md` has the rows.

## What the owner must do

- **Decide the licence of the built window and engine.** The Stage module is compiled into the window bundle and the stage package into the frozen engine, so a FormBench release ships FormDirector-licensed code inside an Apache-2.0 app. Either accept that (NOTICE.md says which parts carry which licence, and the release notes should too), or keep the stage out of public builds until FormBench and FormDirector agree.
- **Add the FormDirector licence text to `THIRD-PARTY-NOTICES.txt`** through `setup/notices.py`, so the installers carry it.
- **Each Form app must allow framing** by loopback origins. A bridge of its own (FormLit has one) is welcome and no longer needed: the guide works without it, from the row's `probe.guide`.
- **Installed apps:** FormBench starts an install's bundled engine alone and frames the page it serves, as FormDirector 0.16.0 does; FormMCP, FormPortal, FormSkills and FormTray draw their windows inside the app and open only as their own apps, with their checks as cards in the dock. A new app, or a shell that changes how it starts its engine, needs its entry in `backend/app/stage/family_engines.json` updated (from FormDirector's).
- **FormPublisher** uses FormBench's own default ports (5280, 8280); FormBench ignores those ports for it, so it cannot be staged until one of them moves.
