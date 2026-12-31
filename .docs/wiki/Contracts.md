# Contracts

The seams every FormBench module builds against. Backend modules register commands, hooks, routes and target kinds; frontend modules register views, components and panel contributions. Nothing in the core changes when a feature is added. Read this page before touching any module.

## Laws (binding, from dev-rules)

- **SEDO.** New files are fine. Edits to an existing file are single-region, hand-made replacements against text read in the same turn. No rewrites of working files, no `sed -i`, no patch or diff application, no scripts that write source files, no codemods.
- **Zero DOM flash, flicker or re-render.** Build a view's DOM once at mount; afterwards patch the one node that changed (`setText`, `setAttr`, `toggle`, `show`, `keyed`). Never assign `innerHTML` to a container that is already on screen. Reserve space before async content arrives (`min-height`, fixed sizes, `tabular-nums`). No loading indicator for the first 300 ms; one that appears stays 250 ms (`delayedIndicator`, `busy`). Lists patch keyed items in place. Scroll, focus, selection and typed input survive every update.
- **Stacking.** Every `z-index` is `var(--z-*)` from `design/tokens.css`. Anything that escapes its container renders into `#fb-overlay-root` (use `openDialog`, `openPopover`, `toast`).
- **Icons.** Inline `currentColor` SVG only, through `icon()` / `iconHTML()` in `frontend/src/ui/icons.ts`. No icon packages, no brand logos.
- **No emoji anywhere** (code, UI copy, markdown, commit messages). **No U+2014 em dash in markdown**; use the interpunct `·` or restructure.
- **Near-zero comments.** No commented-out code. Rationale goes in `HASHOUT_LOG.md` (the orchestrator folds module notes in).
- **Tests live in `tests/` folders and run in CI.** `backend/tests/` (pytest) and `frontend/tests/window/` (the window smoke); write only tests the family test plan or its successor names. Scratch scripts still live outside the repo.
- **Tokens only.** Colours, spacing, radii and type come from `design/tokens.css` (vendored unchanged from formai_dev) and `frontend/src/styles/fb-tokens.css`.
- **Versions** are `v*.*.*` with dots. Dependencies are pinned and license-cleared; do not add one without the orchestrator.
- **CI.** GitHub Actions runs checks (frontend typecheck and build, backend compile and boot probe, shell syntax, an em dash and emoji scan) on main, on pull requests and on `compile_v*` branches.

## Backend

### Commands

`backend/app/engine/commands.py` owns the registry. Every action is a function decorated with `@command` in a module named `backend/app/engine/cmd_<domain>.py`; `app.engine.discovery` imports every `cmd_*` module at boot, so a new module needs no registration anywhere else.

```python
from app.engine.commands import Ctx, CommandError, command

@command("reports.submit", "File a bug, feature request, idea or site feedback",
         {"kind": {"type": "string", "required": True, "enum": ["bug", "feature", "feedback", "idea"]},
          "title": {"type": "string", "required": True, "maxLength": 200}},
         role="tester", scope="report", tool="submit_report", rate="10/hour",
         when="Use when the person found a problem or wants something added.")
def submit(ctx: Ctx, kind: str, title: str) -> dict: ...
```

- `params`: JSON-schema-ish dict per parameter (`type` string, integer, number, boolean, array, object; `required`; `enum`; `maxLength`; `description`; `items`). Unknown parameters are refused.
- `mutates` defaults to True. `role` defaults to `visitor` for reads and `tester` for writes. Roles rank `banned < visitor < tester < verified < maintainer < admin`.
- With `FB_LOCAL` on (everywhere but `FB_ENV=production`, so always in the desktop app) the engine signs its one owner account (a tester, or an admin once formai.tools has accepted a reviewer's key) in on the first page it serves, so every call from the window has an account; `app.auth.local` and the Desktop page have the details. The rest of this rule is what a production web deployment does.
- FormBench on the web is internal: a `visitor` read still needs a signed-in account, so a signed-out caller gets 401 "sign in to see FormBench" for every command except `system.info`, `settings.get` and `account.me` (the set `SIGNED_OUT` in `app.engine.commands`). The archived v3.1 pages answer 401 the same way, and the live event stream sends a signed-out socket only its `hello`. The window sends a signed-out visitor to `/signin` before the router starts. `FB_OPEN_READ=1` turns the gate off; it stays off by default because the grades name other companies' products.
- `own=True` on a command lets the local owner run it whatever its role is, for what concerns only this computer (`Ctx.owner`: `FB_LOCAL` on, the owner's own window or `./formbench cli`). It never applies to a token, to an outside agent or to a banned account.
- `scope` is what a personal access token must carry: `read`, `test` (sessions, results, reproductions, proposals), `report` (reports, votes, comments, polls, follows), `maintain` (maintainer actions), `admin`.
- `tool` is the MCP tool name (snake_case verb first, for example `submit_report`, `get_comparison`). `when` is one sentence telling an agent when to use it. Every command sets both.
- `rate` is a token bucket per account (or IP for visitors): `"10/hour"`, `"30/min"`.
- The handler receives `ctx: Ctx` first: `ctx.db` (a SQLAlchemy session, committed by dispatch on success and rolled back on error), `ctx.account` (or None), `ctx.via` (`window`, `api`, `mcp`, `cli`), `ctx.scopes`, `ctx.ip`, `ctx.operator` (True for the local CLI, which acts as admin), `ctx.confirmed` (the call came with the window key, or the person said yes to it: in the window for an outside agent, in the window or on a terminal for the command line). `ctx.require(role)` returns the account or raises 401/403. `ctx.at_least(role)` tests. `ctx.emit(type, audience=None, **payload)` queues a live event that is published only after the transaction commits.
- Errors: raise `CommandError(message, status)` with 404 not found, 409 conflict, 422 invalid, 403 forbidden. Messages are plain sentences shown to people.
- Return plain JSON-able dicts and lists. Times are ISO strings via `app.core.db.iso()`. Account references always use `app.engine.dto.account_ref()`.
- Dispatch paths: `POST /api/commands/{id}` (window and tokens), `./formbench cli <id> key=value [--as handle]`, MCP (one tool per command plus `run_command`). An outside agent's change runs in the engine behind the window through `POST /api/agent/run`, after the person's answer there. The commands in `agent_keys.CONFIRMED` (sending and reviewing) need `ctx.confirmed` (`.docs/wiki/Agents.md`).

### Shared helpers

| Module | Use |
| --- | --- |
| `app.core.db` | `Base`, `now()`, `iso()`, `new_session()`, `session()` |
| `app.core.config` | every `FB_*` setting (the old `FR_*` names are read when the `FB_` one is unset, for one release) |
| `app.core.security` | `random_token`, `hash_token`, `new_api_token`, `sign`/`unsign` (HMAC, TTL) |
| `app.core.events` | `publish` (use `ctx.emit` inside commands) |
| `app.core.lifecycle` | `on_startup(order)`, `on_shutdown`, `context` (async context managers run for the app's life), `route` (extra Starlette routes, used by `/mcp`) |
| `app.core.spa` | `register_meta(fn)` returns Open Graph meta for a path |
| `app.engine.identity` | `resolve(request)`, `start_session(db, account, response, request, method)`, `end_session` |
| `app.engine.targets` | `parse`, `resolve`, `require` for refs such as `report:12`, `row:formvis.r001`, `product:formvis`, `comment:5`, `poll:3`, `session:7`, `account:handle`, `ticket:4` |
| `app.engine.activity` | `record(ctx, kind, target=, product=, data=)`, `notify(ctx, account_id, kind, target=, data=)`, `notify_followers(ctx, target, kind, data=)`, `award(ctx, account_id, reason, target=)` with reasons in `POINTS` |
| `app.engine.settings` | `get(db, key)`, `put`, `snapshot`; keys in `DEFAULTS` |
| `app.engine.hooks` | `@on(name)` and `fire(name, ctx, **kw)` for cross-module reactions |
| `app.engine.dto` | `account_ref`, `account_by_id`, `accounts_by_ids`, `attachment`, `clamp` |

### Hooks

Fired synchronously inside the transaction that caused them. Handlers live in `cmd_*` modules (or modules they import) so discovery loads them.

| Hook | Keyword arguments | Fired by |
| --- | --- | --- |
| `report.created` | `report` | reports |
| `report.verified` | `report` | reports (consensus or maintainer) |
| `report.status` | `report`, `before`, `after` | reports, tickets |
| `row.updated` | `row`, `before`, `after`, `reason` | parity |
| `release.published` | `product`, `version` | tickets (webhook, refresh, manual) |
| `session.finished` | `session` | testing |
| `result.recorded` | `result` | testing |
| `proposal.resolved` | `proposal` | parity |

### Live events

Published on `WS /api/events` after commit. Payloads carry ids and counts, never private data; `audience=account_id` limits an event to that account's sockets.

| Type | Payload |
| --- | --- |
| `activity` | `id, kind, product, target, at` |
| `notification` (audience) | `id, kind, target` |
| `reputation` (audience) | `reputation, role` |
| `vote` | `target, tally` (TallyDTO without `mine`) |
| `comment` | `target, id, action` (added, edited, deleted, hidden) |
| `report` | `id, action, product, status` |
| `poll` | `id, action, ballots` |
| `row` | `id, product, action` (updated, agreed, verified) |
| `comparison` | `product, action` (updated, reverify) |
| `session` | `id, product, action, rows_done` |
| `ticket` | `report, state, url` |
| `product` | `id, action` |
| `settings.changed` | `key` |
| `stage.ran` | `product, command, ok, via, at`: a framed Form app's window sent this command to its engine (never the arguments) |
| `stage.show` | `product`: an outside agent opened this app after the person allowed it; the window goes to its Stage page |

### Data model

All tables live in `backend/app/models/` (one file per domain, already written): `account.py` (accounts, sessions, api_tokens, passkeys, auth_challenges), `parity.py` (products, comparisons, rows, sources, row_revisions, grade_proposals, shipped_rows, row_conflicts, parity_release), `report.py` (reports, report_rows, reproductions, status_changes, comments, flags), `social.py` (votes, polls, poll_options, poll_ballots, follows, activities, notifications, reputation_events), `testing.py` (test_sessions, results, row_verifications), `ticket.py` (tickets, webhook_deliveries, releases), `core.py` (settings, attachments). A module may add a column to its own domain file only, additively. There are no Alembic migrations: on every start (and on `./formbench migrate`) `app/core/migrate.py` creates missing tables, adds missing columns and creates missing indexes, and never drops, renames or retypes anything. A new column therefore needs a default the database can hold (a plain value, `list`, `dict` or `now`) or must be nullable; a new primary-key or unique column is reported as skipped, not added.

## Command catalogue

DTO shapes are defined once in `frontend/src/engine/types.ts`; backend results must match them field for field.

### Parity · `cmd_parity.py` (owner: parity-engine)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `products.list` | visitor | `group?` | the loaded release's product records, Form apps first, each with `has_comparison` (Form apps also carry `hue`, `group`, `status`, `sort`) |
| `products.get` | visitor | `product` | `ProductDTO` |
| `products.update` | admin, admin | `product`, `name?`, `repository?`, `hue?`, `status?`, `group?`, `release_version?`, `release_url?`, `release_date?` | `ProductDTO` |
| `comparisons.get` | visitor | `product` | the release comparison (`product`, `status`, `rivals_only`, `baseline`, `lanes`, `tested`, `categories`, `rows`, `sources`, `scores`, ...) plus `release: {version}`, `lane_names`, `freshness: {lane: {days, stale}}`, open `proposals`, `baseline_lane` (the replaced product as a lane, `derived` when it is full by definition, or null), `current` (`{product: {version, date, read, from}}`) and `standing` (`{lane: {graded, current, read, behind}}`) |
| `overview.get` | visitor | none | `{release: <parity.release.status>, board: [{product, name, wave, status, rivals_only, baseline: {id, name, derived, parity}, best_rival, grades, missing, graded: {graded, current, read, behind}, parity, read, starred, stars, n, total, coverage, reference, rank, of, unranked, beyond, beyond_score, untested, rows, freshness_days, stale}]}` ranked apps first, then best first. `read` is the parity once every grade has three sources, `starred` how many of the `n` grades have an asterisk (`stars` splits them by grade), `unranked` is `coverage`, `no rows` or null, `best_rival` is null when the app or every rival is unranked, and `beyond_score` has the same fields for the Beyond rows with a rank of its own; the older `OverviewDTO` fields are still sent |
| `analytics.get` | visitor | none | the dashboards' figures in one read (`Analytics` in `frontend/src/engine/analytics-types.ts`): totals, every app, categories, `series` with `first_grades` apart from `grade_changes`, sources, flows, rivals and testing (`cmd_analytics.py`) |
| `parity.release.status` | visitor | none | `{version, released, methodology_version, source, sha256, loaded_at, counts, newest, versions_read_at}` |
| `parity.release.refresh` | maintainer, maintain, or the local owner | none | the status after asking formai.tools (then formai.wiki when it does not answer) for a newer release and reading the apps' current versions from the formai.tools catalogue, with `error` or `versions_error` when one of them could not be read |
| `parity.propose` | the local owner only (`FB_LOCAL` on), never outside agents | `comparison`, `summary`, `changes`, `not_checked?` | `{path, branch, next}` after writing and committing a proposal in the `parity_checkout` setting's formai-parity checkout |
| `rows.get` | visitor | `row` | `RowDetailDTO` |
| `rows.history` | visitor | `row`, `limit?` | `RowRevisionDTO[]` |
| `rows.update` | maintainer, maintain | `row`, `reason` (required), `lane?` (default `m`), `grade?`, `evidence?`, `feature?`, `baseline_note?`, `sources?`, `confidence?`, `scored?` | `RowDTO` |
| `rows.create` | maintainer, maintain | `product`, `cat`, `feature`, `grade`, `reason`, `evidence?`, `baseline_note?` | `RowDTO` |
| `proposals.create` | tester, test | `row`, `grade`, `evidence`, `lane?`, `release?` | `ProposalDTO` |
| `proposals.list` | visitor | `product?`, `status?`, `limit?` | `ProposalDTO[]` |
| `proposals.resolve` | maintainer, maintain | `proposal`, `decision` (accept, reject), `note?` | `ProposalDTO` |
| `updates.list` | maintainer, maintain | `product?` | `UpdateQuestionDTO[]` (open questions only) |
| `updates.resolve` | maintainer, maintain | `conflict`, `choice` (mine, shipped) | `UpdateQuestionDTO` |
| `search.query` | visitor | `q`, `limit?` | `SearchDTO` |
| `parity.import_legacy` | admin, admin | `file?`, `write_json?` | import summary |
| `parity.verify_import` | visitor | none | per-product expected versus actual scores and a mismatch count |
| `parity.import` | admin, admin | `product?` | upsert from `data/parity/*.json` |
| `parity.export` | admin, admin | `product?` | written paths |

Official score per lane: Full 1, Partial 0.5, None 0, over scored rows (the v3.1 method). For a comparison loaded from a formai-parity release, untested cells, other sections and retired rows are left out, and a grade with fewer than three separate sources (`starred`, shown with an asterisk) counts for half its points, as its methodology says (`.docs/wiki/Parity-Data.md`). `ProductDTO.official` is the Form lane's score. Archive pages are served verbatim at `GET /api/archive/v3.1/{product}`.

### Accounts · `cmd_account.py`, `routers/auth.py` (owner: accounts)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `account.me` | visitor | none | `Me` or null |
| `account.update` | tester, report | `display_name?`, `bio?`, `links?` | `Me` |
| `account.get` | visitor | `handle` | `Profile` |
| `accounts.list` | admin, admin | `q?`, `role?`, `limit?` | `AccountRef[]` |
| `roles.set` | admin, admin | `handle`, `role` | `AccountRef` |
| `tokens.list` | tester, read | none | `TokenDTO[]` |
| `tokens.create` | tester (window or CLI only) | `name`, `scopes`, `expires_days?` | `{ token, info: TokenDTO }`, the token shown once |
| `tokens.revoke` | tester | `id` | `{ ok }` |
| `passkeys.list` / `passkeys.rename` / `passkeys.remove` | tester | `id`, `name` | `PasskeyDTO[]` / `PasskeyDTO` / `{ ok }` |

HTTP: `GET /api/auth/github/start?next=`, `GET /api/auth/github/callback`, `POST /api/auth/passkey/{register,login,signup}/{options,verify}`, `POST /api/auth/dev` (only with `FB_DEV_LOGIN=1` outside production), `POST /api/auth/logout`. First sign-in assigns `admin` or `maintainer` when the GitHub login or handle is in `FB_ADMINS` or `FB_MAINTAINERS`.

### Reports, comments, flags, attachments · `cmd_report.py`, `routers/attachments.py` (owner: reports)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `reports.list` | visitor | `kind?`, `product?`, `site?`, `status?` (a status or `active`), `sort?` (top, new, reproduced, updated), `q?`, `author?`, `row?`, `cursor?`, `limit?` | `Page<ReportDTO>` with `total` |
| `reports.get` | visitor | `report` | `ReportDetailDTO` |
| `reports.submit` | tester, report, `10/hour` | `kind`, `title`, `product?`, `site?`, `body?`, `release?`, `environment?`, `steps?`, `expected?`, `actual?`, `severity?`, `rows?`, `attachments?`, `session?` | `{ report: ReportDTO, similar: ReportRef[] }` |
| `reports.similar` | visitor | `title`, `product?`, `kind?` | `ReportRef[]` |
| `reports.update` | author in edit window, or maintainer | `report`, editable fields | `ReportDTO` |
| `reports.reproduce` | tester, test | `report`, `release?`, `environment?`, `note?`, `session?` | `{ report, reproduction }` |
| `reports.unreproduce` | tester, test | `report` | `ReportDTO` |
| `reports.set_status` | maintainer, maintain, or the local owner (not to `verified`) | `report`, `status`, `note?`, `fixed_in?` | `ReportDTO` |
| `reports.mark_duplicate` | maintainer, maintain | `report`, `of` | `ReportDTO` |
| `reports.verify` | maintainer, maintain | `report` | `ReportDTO` |
| `reports.counts` | visitor | `product?` | `{ products: {id: {open_bugs, verified_bugs, features, total}}, rows: {row_id: open_count} }` (rows only with `product`) |
| `comments.list` | visitor | `target` | `CommentDTO[]` oldest first |
| `comments.add` | tester, report, `30/hour` | `target`, `body`, `parent?` | `CommentDTO` |
| `comments.edit` / `comments.delete` | author or maintainer | `comment`, `body` | `CommentDTO` / `{ ok }` |
| `flags.create` | tester, report | `target`, `reason` | `{ ok }` |
| `flags.list` | maintainer, maintain | `status?` | `FlagDTO[]` |
| `flags.resolve` | maintainer, maintain | `flag`, `action` (dismiss, hide, delete), `note?` | `FlagDTO` |
| `attachments.get` | visitor | `ids` | `AttachmentDTO[]` |

`POST /api/attachments` (multipart `file`, signed in, size cap `FB_MAX_UPLOAD_MB`, types png, jpeg, webp, gif, mp4, webm, txt, log, json) returns `AttachmentDTO`; `GET /api/attachments/{id}/{name}` serves it (images inline, everything else as a download, `nosniff`).

A bug is **verified** when `verify.min_independent` distinct accounts (the author plus reproducers) report it on the same release, or a maintainer verifies it, or a reproduction from an agent session by a verified tester counts when `verify.agent_counts` is on. Verification sets status `verified` (from open or triaged), fires `report.verified`, awards `report_verified` to the author and `reproduction_counted` to reproducers, records activity and notifies the author and followers. Status lifecycle: open, triaged, verified, in_progress, fixed (with `fixed_in`, awaiting verification), verified_fixed, roadmap (with a reason), wont_fix (with a reason), duplicate, closed.

### Social · `cmd_social.py` (owner: social)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `votes.cast` | tester, report, `120/hour` | `target`, `dimension` (up, stance, matters, rating), `value?` (1 or 0 for up and matters; 1 to 5 for rating; 0 clears), `stance?` (agree, disagree, or null to clear), `grade?` (with disagree) | `TallyDTO` |
| `votes.tally` | visitor | `targets` (array, max 400) | `{ target: TallyDTO }` |
| `polls.list` | visitor | `status?` (open, closed, all), `scope?`, `product?`, `cursor?`, `limit?` | `Page<PollDTO>` |
| `polls.get` | visitor | `poll` | `PollDTO` |
| `polls.create` | role from `polls.min_role`, report, or the local owner | `question`, `options` (2 to 10), `kind`, `description?`, `product?`, `site?`, `closes_at?`, `results_visibility?`, `max_choices?`, `official?` (maintainer) | `PollDTO` |
| `polls.vote` | tester, report | `poll`, `choices` (option ids, ordered for ranked) | `PollDTO` |
| `polls.close` | author or maintainer | `poll` | `PollDTO` |
| `follows.set` | tester, report | `target`, `on` | `{ target, on, followers }` |
| `follows.state` | visitor | `targets` | `{ target: FollowStateDTO }` |
| `follows.list` | tester, read | none | `{ target, title, url, kind }[]` |
| `feed.list` | visitor | `scope?` (all, following, product), `product?`, `kinds?`, `cursor?`, `limit?` | `Page<ActivityDTO>` |
| `notifications.list` | tester, read | `unread_only?`, `cursor?`, `limit?` | `Page<NotificationDTO>` plus `unread` |
| `notifications.read` | tester, read | `ids?`, `all?` | `{ unread }` |
| `leaderboards.people` | visitor | `kind` (testers, reporters) | `LeaderPersonDTO[]` |

Valid dimensions: `up` on report, comment and poll targets; `stance` and `matters` on rows; `rating` on products. Nobody votes on their own report or comment (409). A comment upvote awards `comment_upvoted` once per voter. Ranked polls count Borda points (first choice gets n points for n options).

### Testing and rankings · `cmd_testing.py` (owner: testing)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `sessions.start` | tester, test, `120/hour` | `product`, `release?` (defaults to the product's release), `environment?`, `mode?` (manual, agent), `agent?` (`{client, model}`), and which checks: nothing for every row in force, or `grades?` (full, partial, none), `categories?` (ids, names or indexes), `rows?`; `into?` (an open session of yours for the same app and release, which takes the checks in) | `SessionDetailDTO` with `resumed` |
| `sessions.get` | visitor | `session` | `SessionDetailDTO` |
| `sessions.list` | visitor | `product?`, `account?` (handle), `mine?`, `status?`, `cursor?`, `limit?` | `Page<SessionDTO>` |
| `sessions.record` | owner, test | `session`, `row`, `observed`, `note?`, `suggestion?` (`{kind, text}`), `attachments?`, `guided?`, `command_seen?` (true from the window only) | `{ result, verification, session }` |
| `sessions.jot` | owner, test | `session`, `row`, `note?`, `suggestion?`; an empty text takes one back | `{ row, note, suggestion, observed }`; works before there is an outcome |
| `sessions.finish` | owner, test | `session`, `transcript?` (agent log, capped at 200 KB), `summary?` | `{ session, agreed_rows, verified_rows, mismatches: {row, feature, observed, official, starred}[], suggestions: {row, feature, observed, official, starred, note, kind, text}[], kept_as_skip }` |
| `sessions.abandon` | owner, test | `session` | `SessionDTO` |
| `results.for_row` | visitor | `row`, `release?` | `RowResultsDTO` |
| `verification.status` | visitor | `product`, `release?` | `VerificationStatusDTO` |
| `verification.set` | maintainer, maintain | `row`, `observed`, `release?` | `RowVerificationDTO` |
| `rankings.get` | visitor | `by?` (official, beyond, community, satisfaction, momentum, bugs) | `{ by, items: RankingDTO[] }`; `rank` is null for an app that order cannot measure, and those stand last |
| `leaderboards.rows` | visitor | `kind` (gaps, broken), `product?`, `limit?` | `LeaderRowDTO[]` |

**Rows in force.** Everything that offers all checks of an app offers the same rows: not retired, and either Beyond, or parity rows that are not marked as unscored. Reference rows are never among them. The rule is `release.in_force` in the engine (`scores.in_force` for a stored row) and `inForce` in `modules/testing/scope.ts`; never filter on `scored` alone.

**Scope.** A session's `scope` is `{kind, grades?, categories?, rows, of}`: `all`, `grades`, `categories` or `chosen`, how many rows in force it holds and how many the app has. `chosen` is any other choice, also a session from before 0.15.0 that lacks rows the app has now. The same scope again resumes the open session; another scope, or an agent beside a person, opens a session of its own. Recording a row in force outside the scope takes the row in instead of refusing it. An open session follows its scope when a newer parity release is loaded, and keeps every row that has a result, a note or a suggestion.

**Suggestions.** Any check may carry one: `improve` (how it should work), `setting` (a setting or field that should exist), `grade` (the official grade looks wrong) or `check` (the check itself is unclear or wrong), with 1 to 1,000 characters. What was jotted on a check without an outcome is kept as Skip when the session is finished.

A row result is **verified** for a release only when nodemode-ai or gbarnai has reviewed a benchmark that holds it (`via: review`, `verified: true`; `.docs/wiki/Benchmarks.md`). When `verify.min_independent` distinct accounts observed the same outcome (`via: consensus`, or `agent` when agent sessions by verified testers with a transcript make up the number and `verify.agent_counts` is on), that is information, shown as "2 testers saw the same", and gives no badge; nor does `verification.set` (`via: maintainer`), which settles the outcome the score counts. The community score: works 1, partial 0.5, broken and missing 0, over scored rows with a settled outcome of any of these kinds for the product's current release; `agreed_rows` counts them, `verified_rows` the reviewed ones among them, and `coverage_pct` is agreed rows over scored rows. It is always shown beside the official score and never changes it. On `release.published` the testing module flags the comparison for re-verification and notifies followers of the product.

### Submissions and reviews · `cmd_submissions.py`, `app/submissions/*` (owner: submissions)

`submissions.preview`, `submissions.export`, `submissions.send`, `submissions.list`, `github.start`, `github.finish`, `github.unlink`, `reviews.who`, `reviews.setup`, `reviews.queue` and `reviews.decide`, with their parameters and rules in `.docs/wiki/Benchmarks.md`. The `github.*` commands run in the window only. `submissions.export`, `submissions.send` and `reviews.*` are the local owner's, from the window or the command line, and are in `agent_keys.OWNER_ONLY`. `app/submissions/submission_file.py` imports nothing from FormBench: formai.tools runs a copy, so the two change together.

### Tickets and releases · `cmd_ticket.py`, `routers/github_hooks.py` (owner: tickets)

| Command | Role, scope | Params | Returns |
| --- | --- | --- | --- |
| `tickets.open` | maintainer, maintain | `report`, `repo?` (`owner/name`, defaults to the product repository) | `TicketDTO` |
| `tickets.get` | visitor | `report` | `TicketDTO` or null |
| `tickets.list` | maintainer, maintain | `state?`, `product?`, `cursor?`, `limit?` | `Page<TicketDTO>` |
| `tickets.sync` | maintainer, maintain | `ticket` | `TicketDTO` |
| `tickets.preview` | maintainer, maintain | `report` | `{ repo, title, body, labels }` |
| `releases.list` | visitor | `product` | `ReleaseDTO[]` newest first |
| `releases.refresh` | maintainer, maintain | `product?` | `{ checked, added: ReleaseDTO[] }` |
| `releases.add` | maintainer, maintain | `product`, `version`, `url?`, `notes?`, `published_at?` | `ReleaseDTO` |

GitHub App credentials (`FB_GITHUB_APP_ID`, `FB_GITHUB_APP_PRIVATE_KEY_FILE`) or a token (`FB_GITHUB_TOKEN`) open issues; without either, tickets stay `pending` with the issue text ready to copy. `POST /api/hooks/github` verifies `X-Hub-Signature-256` with `FB_GITHUB_WEBHOOK_SECRET`, deduplicates by delivery id, maps `issues` closed to report `fixed` (awaiting verification) and reopened back to `in_progress`, and turns `release` published into `release.published`.

### System · `cmd_system.py` (owner: orchestrator)

`system.info`, `settings.get`, `settings.set`.

## Frontend

### Modules

Every feature lives in `frontend/src/modules/<domain>/index.ts`, loaded eagerly by `import.meta.glob` in `main.ts`. A module registers what it contributes and reaches other modules through the registry. The one exception is the parity data: `home`, `dashboards` and `testing` read it through `modules/parity/store.ts`, `lanes.ts` and `board.ts`, so a grade, a version and the replaced product are worked out in one place. CSS for a module lives beside it and is imported by the file that uses it.

### Registry (`frontend/src/app/registry.ts`)

- `registerView({ id, path, nav?, title(ctx), mount(root, ctx), enter?(ctx), leave?() })`. `mount` runs once, the first time the route is visited, into a dedicated `<section>` that stays in the DOM; `enter` runs on every activation with fresh params and query. Paths use `:param`; static segments win over params.
- Components shared across modules are provided by their owner with `provide(name, factory)` and used by others with `render(name, ...args)` (an empty hidden placeholder when absent). Names and signatures are the `Components` interface: `comments`, `upvote`, `stance`, `rating`, `follow`, `flag`, `attachmentPicker`, `attachmentList`, `ticket`, `bell`, `account`, `reportButton`, `submitBenchmark` (a finished session's id; it fires `fb:ready` once it has painted).
- Panels contributed into other pages: `contribute(point, { id, label, order, icon?, minRole?, render })` for `admin.panels`, `mod.panels`, `settings.panels`, `profile.tabs` (gets `Profile`), `row.panels` (gets `RowDTO`, `ProductDTO`), `product.panels` (gets `ProductDTO`), `report.panels` (gets `ReportDTO`), `account.menu`.

### Engine client

- `cmd<T>(id, params)` posts to `/api/commands/{id}` with the client header; failures throw `EngineError(message, command, status)`. A 401 dispatches `fb:auth-required`, which the accounts module answers with the sign-in dialog.
- `events.on(type, fn)` subscribes to live events; `events.reconnect()` after sign-in or sign-out (done by `setMe`).
- `session.ts`: `me()`, `setMe()`, `onMe(fn)`, `atLeast(role)`, `requireSignIn(reason)`, `ready`. It mirrors `data-signed-in` and `data-role` onto `<html>` and caches them for `prepaint.js`, so role-gated chrome is right on first paint.
- `catalog.ts`: `products()` (cached `products.list`), `product(id)`, `productSync(id)`.

### UI kit (`frontend/src/ui/`)

`dom.ts` (`h`, `append`, `setText`, `setAttr`, `toggle`, `show`, `keyed`, `delayedIndicator`, `busy`), `icons.ts`, `format.ts` (`relTime`, `shortDate`, `dateTime`, `num`, `pct`, `pts`, `plural`, `joinAnd`, `timeEl`), `markdown.ts` (`markdown`, `markdownHTML`, `plainText`; raw HTML disabled), `overlay.ts` (`openDialog`, `confirmDialog`, `openPopover`, `toast`), `badges.ts` (`gradePill`, `observedPill`, `statusPill`, `roleBadge`, `productChip`, `avatar`, `accountLink`, `STATUS_LABEL`), `fields.ts` (`field`, `textInput`, `textArea`, `select`, `productSelect`, `segmented`, `checkbox`, `detectOS`), `table.ts` (`dataTable`, `searchField`, `viewTabs`, `chip`), `appicon.ts` (`appIcon`), `dashkit/` (`dashPage`, `pageHeader`, `kpiCard`, `cardGrid`, `card`, `section`, `legendChips`) and `charts/`.

`charts/` holds hand-built SVG and HTML charts, each `(host, opts) => { update, destroy }`: `bars`, `stackedBars`, `donut`, `lines`, `histogram`, `dumbbell` (its third lane is the product an app is used instead of), `sankey`, and the comparison forms `laneBars` (one bar of grades per product), `barGrid` (parity by category, a column per product), `pairBars` (one line per paid product) and `bands` (the family by how much each app covers). A grade is always a shape and a word as well as a colour: a full, half, empty or dashed circle.

Shared classes in `styles/fb-ui.css`: `page`, `page-head`, `page-title`, `lede`, `eyebrow`, `section`, `section-head`, `section-title`, `card`, `card-hue`, `grid-tiles`, `empty`, `reserve` (with `--reserve`), `btn`, `btn-primary`, `btn-small`, `btn-ghost`, `btn-danger`, `link-btn`, `actions`, `pill` (`data-grade`, `data-observed`, `data-status`), `chip` (with `data-product` for the app's hue), `avatar`, `who`, `role-badge`, `field`, `input`, `textarea`, `select`, `check-row`, `form`, `form-row`, `seg`, `tabs`, `tab`, `table`, `table-wrap`, `meter` (`m-full`, `m-part`, `m-none`), `figs`, `fig`, `fig-value`, `fig-note`, `list`, `list-row`, `list-main`, `list-title`, `list-meta`, `counter`, `md`, `menu`, `menu-item`, `menu-sep`.

### Routes

| Path | View | Owner |
| --- | --- | --- |
| `/` | Home | parity-views |
| `/board` (query `sort`, `dir`, `view`, `q`) | Parity board | parity-views |
| `/compare` (query `app`, `lanes`) | Find a product, or apps side by side | parity-views |
| `/compare/:product` (query `row`, `view`: `category` or `table`, `maintain`) | One app against the product it is used instead of | parity-views |
| `/dashboard`, `/dashboard/{flows,history,rivals,sources,testing}` | Dashboards | parity-views |
| `/about` | How scoring works | parity-views |
| `/rankings` (query `by`) | Rankings and leaderboards | testing |
| `/test` (query `product`), `/test/:session` | Pick an app to test, and the checklist | testing |
| `/stage` (query `app`, `row`) | The test stage | stage |
| `/prefs` (query `cat`) | Preferences | prefs |
| `/reports`, `/reports/new`, `/reports/:id` | Reports | reports |
| `/polls`, `/polls/new`, `/polls/:id` | Polls | social |
| `/pulse` | Activity feed | social |
| `/u/:handle` | Profile | accounts |
| `/signin` | Sign in | accounts |
| `/settings`, `/admin`, `/mod` | Tabbed shells fed by contributions | orchestrator |

### Shell slots

The account button mounts into `#fb-slot-account-in` and the notification bell into `#fb-slot-bell` (both 36 by 36, shown only when `<html data-signed-in>`), so signing in never shifts the bar.

## Ownership

| Module | Backend | Frontend |
| --- | --- | --- |
| orchestrator | `app/core/*`, `app/engine/{commands,discovery,identity,targets,activity,settings,hooks,dto}.py`, `app/models/*`, `app/routers/{commands,events,system}.py`, `app/main.py`, `app/cli.py`, `cmd_system.py` | `src/app/*`, `src/engine/*`, `src/ui/*`, `src/styles/*`, `src/main.ts`, `index.html`, `public/*`, `modules/system` |
| parity-engine | `app/parity/*`, `cmd_parity.py`, `cmd_release.py`, `cmd_analytics.py`, `routers/archive.py`, `data/release/*`, `data/registry.json`, `data/parity/*`, `data/schema/*` | none |
| parity-views | none | `modules/parity/*`, `modules/home/*`, `modules/dashboards/*`, `ui/charts/*`, `ui/dashkit/*`, `ui/table.ts` |
| accounts | `app/auth/*`, `cmd_account.py`, `routers/auth.py` | `modules/accounts/*` |
| reports | `app/reports/*`, `cmd_report.py`, `routers/attachments.py` | `modules/reports/*` |
| social | `app/social/*`, `cmd_social.py` | `modules/social/*` |
| testing | `app/testing/*`, `cmd_testing.py` | `modules/testing/*` |
| submissions | `app/submissions/*`, `cmd_submissions.py`, `data/schema/submission.schema.json` | `modules/submissions/*` |
| tickets | `app/tickets/*`, `cmd_ticket.py`, `routers/github_hooks.py` | `modules/tickets/*` |
| mcp | `app/mcp_server.py`, `app/mcp_stdio.py`, `routers/mcp_http.py`, `setup/agents.py`, `routers/agents.py` | `src/app/{agent-consent,window-key}.ts` |
| agent dock | `app/dock/*` (`agent_lookup.py` unchanged from the family), `routers/dock.py` | `src/dock/*` (unchanged from the family), `modules/agent-dock/*` |
| android | `formbench_android.py`, `app/engine/stage_phone.py`, `app/routers/android.py`, `app/auth/no_passkeys.py` | `src/app/android.ts`, `../android/*` |
| public | `app/public/*`, `routers/public_api.py`, `routers/embed.py`, `deploy/*` | `src/embed/*`, `vite.embed.config.ts` |
| skills | `.claude/skills/*`, `.agents/skills/*`, `agents/manifest.json`, `.mcp.json`, `AGENTS.md` | none |
