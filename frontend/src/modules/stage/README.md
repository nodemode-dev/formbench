# frontend/src/modules/stage

The window half of FormBench's test stage (`/stage`): pick a Form app and the version under test, install it through FormPortal or start it, show its own window in a frame, talk to it over the FormBench test bridge, and walk the comparison rows that carry a probe while recording Works, Partial, Broken, Missing or Skip through the test-session commands.

## Licence

The files in this folder adapt FormDirector 0.14.1's Studio (`nodemode-dev/formdirector` at d2d9561, `frontend/src/ui/studio-view.ts` and `studio-link.ts`): the frame holder, its sandbox and permissions, the status card and the Open outside fallback. They stay under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0, in `LICENSE` beside this file. Everything else in FormBench is Apache-2.0 (the repository's `LICENSE`); `NOTICE.md` records the split.

| File | What it does |
| --- | --- |
| `index.ts` | Loads the view and its stylesheet; the window shell finds it like every module |
| `view.ts` | The Stage page: app and version, frame, card, guided checks and recording |
| `bridge.ts` | The parent side of the test bridge (`bench.hello`, `ui.targets`, `ui.highlight`, `command.ran`) |
| `types.ts` | The shapes the stage reads from the engine and the bridge |
| `stage.css` | The page's styles, `fb-` names and tokens only |

`docs/TEST-STAGE.md` explains the whole stage.
