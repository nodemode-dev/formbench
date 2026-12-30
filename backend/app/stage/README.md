# backend/app/stage

The engine half of FormBench's test stage: which Form apps are on this computer, whether they run, their window address, whether that window lets FormBench frame it, starting and stopping the apps FormBench starts, and the `formai://` link that hands an install to FormPortal.

## Licence

This folder holds only code and data adapted from FormDirector 0.16.0 (`nodemode-dev/formdirector` at 3878b27; first adapted from 0.14.1 at d2d9561). That code stays under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0, in `LICENSE` beside this file. FormBench's own code for the stage lives outside this folder and is Apache-2.0 (the repository's `LICENSE`); `NOTICE.md` records the split and `python3 setup/notices.py --check` keeps it.

| File | Licence | Adapted from | What it does |
| --- | --- | --- | --- |
| `family.py` | FormDirector (`LICENSE`) | `backend/app/services/family.py` | Probes the ports (a port counts only when its reply names the app; others are `strangers`), checks whether a window can be framed (`frame_check`), starts an app from its checkout or, for an install, its bundled engine alone by its recipe with the claim code or key its shell would give it, reads its claim link or key line, gives the window `address`, `base` and `outside` and whether the Stage offers the app (`studio`), relays refusing engines through `frame_proxy`, gives each child the platform's Playwright browser folder, keeps the key it made for a headless run (`held_key`), stops what it started, and opens a `formai://` link |
| `frame_proxy.py` | FormDirector (`LICENSE`) | `backend/app/services/frame_proxy.py` | The loopback relay (ports 47300 to 47399) for engines that refuse frames: rewrites `Host`, `Origin` and `Referer` upstream, drops `X-Frame-Options` and the isolation headers and sets `frame-ancestors` to FormBench's own window origins downstream. Every app the Stage frames goes through it. For FormBench's own frame alone it adds one script tag to the page; it serves that script, names the commands it sees the window send (never their arguments), and passes every other byte on untouched |
| `guide.js` | FormDirector (`LICENSE`) | `frontend/src/dock/tour.ts` and the `.ft-tour` rules in `dock.css` | The guide in the app's window: finds a step's control, opens it when the step says so, draws the ring and the step card, notices when the person did the step, and talks to the Stage. Plain JavaScript, served as it is |
| `family_engines.json` | FormDirector (`LICENSE`) | `backend/app/data/family_engines.json` | Each installed app's engine program, arguments, environment and working folder, how its window is let in (`claim_env`, `key_env`, `key_line`, `window_path`), `frame: proxy`, `page_once`, `studio`, and the relay's `frame_ports` |
| `portal.py` | FormDirector (`LICENSE`) | `backend/app/services/portal.py` | Reads FormPortal's record of installed apps (`installed.json` in FormPortal's folder, plus app folders it has not recorded) and finds each install's program |
| `apps.py` | FormDirector (`LICENSE`) | the family list in `backend/app/data/family.json` and the port split in `family.apps()` | The Form family's ids, names and default ports, and each app's window and engine port |
| `__init__.py` | none (empty) | | Makes `app.stage` a package |
| `README.md`, `HASHOUT_LOG.md` | Apache-2.0 | | FormBench's notes on this folder |
| `LICENSE` | | | FormDirector's licence text |

FormBench's own stage code, all Apache-2.0: the engine commands in `app/engine/cmd_stage.py`, the relay's page handling in `app/engine/stage_page.py`, the opening of an AppImage in `app/engine/stage_image.py` and FormPortal's catalogue ids and install record names in `app/engine/stage_ids.py` (which `apps.py` re-exports). Code adapted from FormDirector goes in this folder and nowhere else; FormBench's own code goes outside it. `docs/TEST-STAGE.md` explains the whole stage.
