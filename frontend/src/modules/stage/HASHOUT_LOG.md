# HASHOUT_LOG · frontend/src/modules/stage · FormBench

Why the Stage page is the way it is. Newest first. Source files stay comment-free.

## FormDirector 0.15.3: base, outside, any secret, the relay · _unreleased (view.ts; ../stage-bench/types.ts) {#director-0153}

- `stage.apps` now gives `base` (the frame's address with any secret dropped), `outside` (the app's own address) and `claim` for any secret, which may sit in the fragment (`#claim=`, `#dam-key=`) or the query (`/desktop/enter?key=`), on the relay's port for an engine that refuses frames. The page no longer cuts at `#` to find a base: frames are made and compared on `base`, a kept claim matches a frame by origin (a key link's path is not the base's), and Reload stays a real navigation (blank, then `base` with a new `#formbench=` nonce).
- The nonce is still appended to whatever the address carries: `#claim=<code>&formbench=<n>`, `#dam-key=<key>&formbench=<n>`, `/desktop/enter?key=<key>#formbench=<n>` (the fragment survives the engine's redirect to `/`).
- The bridge's origin is the frame's own origin, taken from `base`, so a relayed window's `http://127.0.0.1:473xx` is the origin the bridge posts to and accepts; nothing else changed in `bridge.ts`. The relay's `frame-ancestors` names FormBench's window origins, so the framed page loads in the window at 5280 and in the desktop window.
- Open outside uses `outside`: the app's own origin when its address holds a secret, so it never shows a relay port or a key; when FormBench started the app and no frame has used its code yet, the code goes with it once (FormDirector's `spent` rule, here the existing `usedClaims`).
- The not-running card adds `why` (an install that opens only as its own app) and names a port another program holds; the Loading card shows the app's own address. The status line says when the window is framed through a relay. Text only, in the existing nodes.

## One licence per folder · _unreleased (view.ts imports; ../stage-bench/index.ts, bridge.ts, types.ts, stage.css) {#licence-split}

- This folder holds only `view.ts`, which carries the frame holder adapted from FormDirector's Studio and so stays under FormDirector's licence as a whole. `bridge.ts`, `types.ts`, `index.ts` and `stage.css` are FormBench's own and moved, unchanged, to `../stage-bench/` (Apache-2.0).
- The window shell loads modules by the eager glob `./modules/*/index.ts` in `src/main.ts`, so the page is now found through `stage-bench/index.ts`, which imports `../stage/view`. This folder has no `index.ts` and the glob does not see it; the module count is unchanged.

## Review fixes: claim, bridge retry, session scope, one record at a time · _unreleased (view.ts, bridge.ts, stage.css) {#stage-fixes}

- The claim. `stage.open` answers at spawn, before the app has printed its claim line, so its reply has none. The engine now includes the claim in `stage.apps` (and in an idempotent `stage.open`) for apps FormBench started, once the app announced it. Every poll passes each app through `noteApp`, which keeps an unused `#claim=` address per app (a used one is never taken again, since a code works once) and forgets it when the app stops. An app FormBench started gets no frame until its claim is known, up to 12 s from the first time its window answered (`CLAIM_WAIT`); the card says it is waiting meanwhile. The frame is then made once, at the announced base with `#claim=...&formbench=<nonce>`. After 12 s with no claim the frame loads the plain address, so an app that never prints one still shows.
- Frames are compared by `sameWindow` (scheme, port and path), not by the whole address, so `localhost:P` becoming `127.0.0.1:P` no longer drops and rebuilds a frame that already shows the window; only a different port does.
- Reload is a real navigation: the frame goes to `about:blank` and, on that load, to the base with a new `#formbench=` nonce. Setting the address directly was only a fragment change for an app that had already trimmed its address with `replaceState`, so the app kept the old nonce.
- `bench.hello` no longer gives up. After 15 tries 600 ms apart (about nine seconds) the side panel says the app has not answered and that FormBench keeps asking; tries then back off by half each time to 8 s and go on until the frame is dropped or reloads. A frame `load` starts a fresh bridge, as before. The bridge line reserves two lines so its messages swap without moving the list.
- A session is resumed only when its scope holds every probe row the stage lists (`sessions.get` rows; sessions with fewer `rows_total` are skipped unread). Otherwise recording starts a new manual session scoped to the probe rows, as `ensureSession` always did. `loadSession` waits for the rows and runs once they are in.
- Record stays disabled while a record request is in flight (`recording`); the 3 s poll repaint used to re-enable it, so it could be sent twice.
- The card's run lines are keyed by position and their text patched in place, so a new log line no longer rebuilds all six list items.
- Colours read only the `--fb-*` tokens; the `--fr-*` fallbacks are gone.
- Checked against a mock engine and a fake app window (claim announced on the fourth poll, `bench.hello` answered only after 12 s) under 4x CPU and a slow network: one frame, loaded once at `127.0.0.1` with claim and nonce; the bridge reported on; Record disabled across a poll while the request ran and one `sessions.record` sent; a session with a narrower scope not resumed and one `sessions.start`; Reload navigated for real with a new nonce; layout shift 0.

## The Stage page · _after v0.10.2 (view.ts, bridge.ts, types.ts, stage.css, index.ts; index.html one nav line) {#test-stage}

- Every node is built in `mount`: the bar, the stage with its card, the side panel with its list and the detail. Afterwards only text, attributes and `hidden` change; the rows and the target chips patch through `keyed`. The card keeps a minimum height so swapping its sentences does not move it (measured 0.0006 before, 0 after, with 4x CPU throttling and a framed app).
- A frame is made only when the app's window answers and its frame state is ok or unknown, and it stays invisible until its `load` event, behind the card, so the page never shows a half-painted window. Frames of other apps are kept, hidden, as FormDirector's Studio does, so switching apps does not reload them.
- The frame address gets `#formbench=<nonce>`, a fresh 128-bit nonce for every load (Reload makes a new one). A claim link from `stage.open` already has a fragment, so the nonce joins it as `#claim=...&formbench=<nonce>`; a child reads `formbench=` anywhere in the fragment.
- The bridge posts only to the frame's origin and accepts replies only from that frame's window and origin. `bench.hello` is retried every 600 ms for about nine seconds because an app's own scripts can start after the frame's `load`. No answer means the bridge is off: the checks and recording still work.
- Rows come from `comparisons.get`: those with a probe that names steps, commands or targets. Highlighting points at the first target, else the first command; each chip points at one. A -32003 answer crosses the chip out and says so in plain words; recording is never blocked by it.
- `command.ran` marks every row whose probe lists that command as seen, and the note sent with the result says so. Arguments are never sent by the app and never stored.
- Results go through `sessions.start` (one manual session per app and version, scoped to the probe rows; an open one is resumed) and `sessions.record`, keyed by the row id. Recording moves to the next unrecorded row.
- New CSS uses `fb-` names; colour tokens read `--fb-*` with the `--fr-*` name as the fallback while the rename lands.
