# HASHOUT_LOG · frontend/src/modules/stage · FormBench

Why the Stage page is the way it is. Newest first. Source files stay comment-free.

## One licence per folder · _unreleased (view.ts imports; ../stage-bench/index.ts, bridge.ts, types.ts, stage.css) {#licence-split}

- This folder holds only `view.ts`, which carries the frame holder adapted from FormDirector's Studio and so stays under FormDirector's licence as a whole. `bridge.ts`, `types.ts`, `index.ts` and `stage.css` are FormBench's own and moved, unchanged, to `../stage-bench/` (Apache-2.0).
- The window shell loads modules by the eager glob `./modules/*/index.ts` in `src/main.ts`, so the page is now found through `stage-bench/index.ts`, which imports `../stage/view`. This folder has no `index.ts` and the glob does not see it; the module count is unchanged.

## The Stage page · _after v0.10.2 (view.ts, bridge.ts, types.ts, stage.css, index.ts; index.html one nav line) {#test-stage}

- Every node is built in `mount`: the bar, the stage with its card, the side panel with its list and the detail. Afterwards only text, attributes and `hidden` change; the rows and the target chips patch through `keyed`. The card keeps a minimum height so swapping its sentences does not move it (measured 0.0006 before, 0 after, with 4x CPU throttling and a framed app).
- A frame is made only when the app's window answers and its frame state is ok or unknown, and it stays invisible until its `load` event, behind the card, so the page never shows a half-painted window. Frames of other apps are kept, hidden, as FormDirector's Studio does, so switching apps does not reload them.
- The frame address gets `#formbench=<nonce>`, a fresh 128-bit nonce for every load (Reload makes a new one). A claim link from `stage.open` already has a fragment, so the nonce joins it as `#claim=...&formbench=<nonce>`; a child reads `formbench=` anywhere in the fragment.
- The bridge posts only to the frame's origin and accepts replies only from that frame's window and origin. `bench.hello` is retried every 600 ms for about nine seconds because an app's own scripts can start after the frame's `load`. No answer means the bridge is off: the checks and recording still work.
- Rows come from `comparisons.get`: those with a probe that names steps, commands or targets. Highlighting points at the first target, else the first command; each chip points at one. A -32003 answer crosses the chip out and says so in plain words; recording is never blocked by it.
- `command.ran` marks every row whose probe lists that command as seen, and the note sent with the result says so. Arguments are never sent by the app and never stored.
- Results go through `sessions.start` (one manual session per app and version, scoped to the probe rows; an open one is resumed) and `sessions.record`, keyed by the row id. Recording moves to the next unrecorded row.
- New CSS uses `fb-` names; colour tokens read `--fb-*` with the `--fr-*` name as the fallback while the rename lands.
