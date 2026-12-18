# backend/app/stage

The engine half of FormBench's test stage: which Form apps are on this computer, whether they run, their window address, whether that window lets FormBench frame it, starting and stopping the apps FormBench starts, and the `formai://` link that hands an install to FormPortal.

## Licence

The files in this folder are adapted from FormDirector 0.14.1 (`nodemode-dev/formdirector` at d2d9561, `backend/app/services/family.py`, `backend/app/services/portal.py` and the family list in `backend/app/data/family.json`). They stay under FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0, in `LICENSE` beside this file. Everything else in FormBench is Apache-2.0 (the repository's `LICENSE`); `NOTICE.md` records the split.

| File | What it does |
| --- | --- |
| `apps.py` | The Form family's ids, names and default ports, FormPortal's catalogue id where it differs from the product id, and the ids an install may be recorded under |
| `portal.py` | Reads FormPortal's record of installed apps (`installed.json` in FormPortal's folder, plus app folders it has not recorded) and finds each install's program |
| `family.py` | Probes the ports, checks whether a window can be framed (`frame_check`), starts an app from its checkout or its install, reads its claim link, stops what it started, and opens a `formai://` link |

The engine commands that use them are FormBench's own, in `app/engine/cmd_stage.py` (Apache-2.0). `docs/TEST-STAGE.md` explains the whole stage.
