# frontend/src/modules/stage

The window half of FormBench's test stage (`/stage`): pick a Form app and the version under test, install it through FormPortal or start it, show its own window in a frame, talk to it over the FormBench test bridge, and walk the comparison rows that carry a probe while recording Works, Partial, Broken, Missing or Skip through the test-session commands.

## Licence

This folder holds only code adapted from FormDirector 0.16.0's Studio (`nodemode-dev/formdirector` at 3878b27, first adapted from 0.14.1 at d2d9561; `frontend/src/ui/studio-view.ts`, `studio-link.ts` and `frame-theme.ts`, and the Live group's rules in `frontend/src/styles/studio.css`): the frame holder, its sandbox and permissions, the kept hidden frames, the status card, Reload from the frame's `base` and Open outside at the app's own address (`outside`), the Live group of tabs and the theme message. That code stays under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0, in `LICENSE` beside this file. FormBench's own code for the page lives in `../stage-bench/` and is Apache-2.0 (the repository's `LICENSE`); `NOTICE.md` records the split and `python3 setup/notices.py --check` keeps it.

| File | Licence | What it does |
| --- | --- | --- |
| `view.ts` | FormDirector (`LICENSE`) | The Stage page: app tabs (Live first, with a count), tools row, frame, card, guided checks and recording. The tab strip and tools row follow the Studio's layout; the frame holder (FormDirector 0.15.3: base, outside, any secret in the address, the relay's address) is adapted from FormDirector; the page around it is FormBench's, under the same licence so the file has one |
| `theme.ts` | FormDirector (`LICENSE`) | Posts the theme message `{type: 'theme', source: 'formbench', follow, theme, light, accent, tokens}` to each frame's own origin on load and on a theme, accent or switch change. Adapted from `frontend/src/ui/frame-theme.ts` |
| `live.css` | FormDirector (`LICENSE`) | The Live and All apps labels with their counts and the tint of a running app's tab, in FormBench's tokens. Adapted from the Live group's rules in `frontend/src/styles/studio.css` |
| `README.md`, `HASHOUT_LOG.md` | Apache-2.0 | FormBench's notes on this folder |
| `LICENSE` | | FormDirector's licence text |

In `../stage-bench/`, all Apache-2.0: `index.ts` (loads `../stage/view` and the stylesheet; the window shell finds modules by `modules/*/index.ts`), `bridge.ts` (the parent side of the test bridge: `bench.hello`, `ui.targets`, `ui.highlight`, `command.ran`), `types.ts` (the shapes the stage reads from the engine and the bridge), `theme-follow.ts` (the "Send my theme to apps on the Stage" setting and its event), `dock.ts` (the resizable, foldable checks dock), `fit.ts` (lays the framed app out at the width its guides are checked at, scaled to the room there is), `meter.ts` (the outcome bar over the app's probes), `walk.ts` (the guided benchmark: the walk through the checks, their steps, the answer, progress, finish), `shot.ts` (the picture beside an answer) and `stage.css` and `walk.css` (the page's styles, `fb-` names and tokens only). The guide drawn inside the app's window is `backend/app/stage/guide.js`, under FormDirector's licence. Code adapted from FormDirector goes in this folder and nowhere else. `docs/TEST-STAGE.md` explains the whole stage.
