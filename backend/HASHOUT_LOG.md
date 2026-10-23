# HASHOUT_LOG · backend · FormRanker

Living log of all comment content, explainers, rationale, TODOs and removed code for the engine. Source files stay comment-free; everything they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.1.0
Last updated: 2026-10-12 · scaffold: command registry, identity, events, models for every domain

---

## Org-navi-map

```
backend/
├── requirements.txt            pinned engine dependencies (Linux, EC2, Windows)
├── requirements_macos.txt      same names, unpinned (macOS wheels)
├── oc_install(.bat)            venv plus pip install
├── boot_backend(.bat)          uvicorn on 127.0.0.1:8280 with reload
└── app/
    ├── main.py                 FastAPI app, lifespan, public CORS, SPA fallback
    ├── version.py              VERSION constant (bumped with package.json)
    ├── cli.py                  ./formranker cli, in-process dispatch as operator
    ├── core/
    │   ├── config.py           every FR_* setting
    │   ├── db.py               engine, Base, sessions, now and iso
    │   ├── events.py           live event bus with per-account audiences
    │   ├── lifecycle.py        startup, shutdown, app-long contexts, extra routes
    │   ├── ratelimit.py        token buckets per command and account
    │   ├── security.py         tokens, hashing, HMAC-signed short-lived values
    │   └── spa.py              serves frontend/dist, injects Open Graph meta
    ├── engine/
    │   ├── commands.py         @command registry, Ctx, Identity, dispatch, catalogue
    │   ├── discovery.py        imports cmd_* modules and routers
    │   ├── identity.py         cookie and bearer resolution, session start and end
    │   ├── targets.py          kind:id references and their resolvers
    │   ├── activity.py         activity feed, notifications, reputation awards
    │   ├── settings.py         site rules with defaults
    │   ├── hooks.py            named cross-module hooks
    │   ├── dto.py              shared serializers
    │   └── cmd_system.py       system.info, settings.get, settings.set
    ├── models/                 one file per domain, imported by load_all
    └── routers/
        ├── commands.py         /api/commands, cross-site guard
        ├── events.py           WS /api/events
        └── system.py           /api/health, /api/config
```

---

## Table of contents

- [app/main.py](#app-main)
- [app/engine/commands.py](#app-engine-commands)
- [app/engine/discovery.py](#app-engine-discovery)
- [app/routers/commands.py](#app-routers-commands)
- [app/core/events.py](#app-core-events)

---

## app/main.py {#app-main}

### app/main.py · frontend catch-all
- refers-to: app/main.py :: frontend (last route)
- kind: rationale
- logged: v0.1.0 · 2026-10-12

The engine serves the built window from one origin (formhub's single-origin pattern), so cookies never cross origins. The catch-all is registered after every router and every lifecycle route, so `/api`, `/mcp` and `/embed/v1/frame` win; unknown `/api/*` paths answer 404 instead of the SPA page.

### app/main.py · PublicCors
- refers-to: app/main.py :: PublicCors
- kind: rationale
- logged: v0.1.0 · 2026-10-12

CORS applies only to `/api/public/` and `/embed/`, for the origins in `FR_PUBLIC_CORS` (formai.dev by default). Commands and auth stay same-origin.

## app/engine/commands.py {#app-engine-commands}

### app/engine/commands.py · dispatch
- refers-to: app/engine/commands.py :: dispatch
- kind: rationale
- logged: v0.1.0 · 2026-10-12

One transaction per command: the handler runs, dispatch commits, and only then are queued `ctx.emit` events published, so a window never patches toward state that rolled back. The CLI identity is an operator (admin with no account) unless `--as handle` is given.

### app/engine/commands.py · internal only (0.6.3)
- refers-to: app/engine/commands.py :: SIGNED_OUT, _authorize; app/routers/archive.py :: archive_page; app/routers/events.py :: stream
- kind: rationale
- logged: v0.6.3 · 2026-10-23

The grades compare the Form apps row by row with named products from other companies, so FormRanker is internal (IP review decision T3 a): reads need a signed-in account. A signed-out caller may still run `system.info`, `settings.get` and `account.me`, which the sign-in page needs; everything else answers 401 "sign in to see FormRanker", which the window turns into its sign-in dialog. The archived v3.1 pages answer 401 too and are cached as private, and a signed-out event socket gets its `hello` and nothing more. `FR_OPEN_READ=1` (`config.OPEN_READ`, shown in `/api/config` as `open_read`) restores signed-out reads. Parameters are still checked before the gate, so a malformed call says what is wrong before it says to sign in.

## app/engine/discovery.py {#app-engine-discovery}

### app/engine/discovery.py · lenient imports
- refers-to: app/engine/discovery.py :: _load
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Outside production a module that fails to import is skipped and listed in `/api/config` under `skipped_modules`, so one broken feature does not take the engine down during development. `FR_STRICT_IMPORTS` (on in production) makes it fatal.

## app/routers/commands.py {#app-routers-commands}

### app/routers/commands.py · _cross_site
- refers-to: app/routers/commands.py :: _cross_site
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Cookie-authenticated calls must carry `x-formranker-client` (a custom header forces a CORS preflight, which other origins cannot pass) and, when an Origin is sent, it must be FormRanker's own. Bearer-token calls are not cookie-bound and skip the check.

## app/core/events.py {#app-core-events}

### app/core/events.py · audiences
- refers-to: app/core/events.py :: publish
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Events are public by default and carry ids and counts only. Notification and reputation events pass `audience`, and only sockets opened with that account's session cookie receive them. The window reconnects its socket when the signed-in account changes.
