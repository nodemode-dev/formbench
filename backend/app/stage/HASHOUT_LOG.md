# HASHOUT_LOG · backend/app/stage · FormBench

Why the test stage's engine code is the way it is. Newest first. Source files stay comment-free.

## One licence per folder · _unreleased (app/stage/__init__.py, apps.py; app/engine/stage_ids.py; app/engine/cmd_stage.py) {#licence-split}

- This folder holds only FormDirector-derived code: `family.py`, `portal.py` and `apps.py`. `apps.py` keeps the family table and `table()`, whose window and engine port split is FormDirector's `family.apps()`.
- FormPortal's catalogue id (`formai`) and the names an install may be recorded under (`formslide` for FormDeck) are FormBench's own findings, so they moved to `app/engine/stage_ids.py` (Apache-2.0). `apps.py` imports and re-exports `catalogue_id` and `recorded_as` so `family.py` reads them through `table_mod` unchanged; `cmd_stage.py` imports `catalogue_id` from `stage_ids` directly.
- `__init__.py` is empty and makes `app.stage` a regular package like every other `backend/app` package, so `--collect-submodules app` in `build_app` freezes it.
- `setup/notices.py --check` lists the code files here and fails on one it does not name, so FormBench's own code cannot land here unnoticed.

## The test stage engine · _after v0.10.2 (app/stage/apps.py, portal.py, family.py; app/engine/cmd_stage.py) {#test-stage}

- Ported from FormDirector 0.14.1, trimmed to what the stage needs: no headless mode, no settings keys, no watch thread and no event stream. `stage.apps` probes on each call instead; a refused loopback connection returns at once, so 47 apps cost a few milliseconds when nothing runs, and `frame_check` runs once per window address and is forgotten when its ports go quiet.
- The family list is a Python table, not a JSON data file, so the frozen engine carries it without a PyInstaller data entry (the build spec is another workstream's).
- FormPublisher's default ports are FormBench's own (5280, 8280). `apps.table` drops any port FormBench itself uses (`FR_PORT`, `FR_FRONTEND_PORT` and the one after it) and reports it in `ports.shared_with_formbench`, so FormBench never frames itself as FormPublisher.
- FormPortal's catalogue calls FormPortal `formai`; every other Form app's catalogue id is its product id. The parity release still gives FormDeck the catalogue id `formslide`, but FormPortal 0.86.0 renamed it `formdeck` (FormPortal `cli/HASHOUT_LOG.md#formdeck-id`), so the link uses `formdeck` and the install record is read under either name.
- `frame_check` accepts a `frame-ancestors` source that names FormBench's window origins or the engine origin, `http:`, `*`, or a `host:*` wildcard that covers them (the bridge contract asks apps for `http://127.0.0.1:*` and `http://localhost:*`). FormDirector's own check did not read the wildcard form.
- Starting needs the person: `stage.open` starts an app only for the window or the local command line (no token scopes); an agent gets the state and the sentence to ask for a start. `stage.install` opens the `formai://` link only for the window with `confirm` true, and never installs anything: FormPortal shows the app's page and the person installs there. `stage.stop` stops only what FormBench started, and the engine stops those on shutdown.
- An app FormBench starts gets `<ID>_WINDOW_CLAIM_PRINT=1` and `<ID>_HOST=127.0.0.1`, as FormDirector does; the claim link it prints is read from its output and given only to the window or command line, once.
