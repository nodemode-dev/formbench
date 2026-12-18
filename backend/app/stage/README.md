# backend/app/stage

The engine half of FormBench's test stage: which Form apps are on this computer, whether they run, their window address, whether that window lets FormBench frame it, starting and stopping the apps FormBench starts, and the `formai://` link that hands an install to FormPortal.

## Licence

This folder holds only code adapted from FormDirector 0.14.1 (`nodemode-dev/formdirector` at d2d9561). That code stays under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0, in `LICENSE` beside this file. FormBench's own code for the stage lives outside this folder and is Apache-2.0 (the repository's `LICENSE`); `NOTICE.md` records the split and `python3 setup/notices.py --check` keeps it.

| File | Licence | Adapted from | What it does |
| --- | --- | --- | --- |
| `family.py` | FormDirector (`LICENSE`) | `backend/app/services/family.py` | Probes the ports, checks whether a window can be framed (`frame_check`), starts an app from its checkout or its install, reads its claim link, stops what it started, and opens a `formai://` link |
| `portal.py` | FormDirector (`LICENSE`) | `backend/app/services/portal.py` | Reads FormPortal's record of installed apps (`installed.json` in FormPortal's folder, plus app folders it has not recorded) and finds each install's program |
| `apps.py` | FormDirector (`LICENSE`) | the family list in `backend/app/data/family.json` and the port split in `family.apps()` | The Form family's ids, names and default ports, and each app's window and engine port |
| `__init__.py` | none (empty) | | Makes `app.stage` a package |
| `README.md`, `HASHOUT_LOG.md` | Apache-2.0 | | FormBench's notes on this folder |
| `LICENSE` | | | FormDirector's licence text |

FormBench's own stage code, all Apache-2.0: the engine commands in `app/engine/cmd_stage.py` and FormPortal's catalogue ids and install record names in `app/engine/stage_ids.py` (which `apps.py` re-exports). Code adapted from FormDirector goes in this folder and nowhere else; FormBench's own code goes outside it. `docs/TEST-STAGE.md` explains the whole stage.
