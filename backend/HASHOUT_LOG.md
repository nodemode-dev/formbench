# HASHOUT_LOG · backend · FormBench

Living log of all comment content, explainers, rationale, TODOs and removed code for the engine. Source files stay comment-free; everything they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.17.1
Last updated: 2026-12-31 · 0.17.1, the version only; 2026-12-31 · 0.17.0, a linked GitHub account (below); 2026-12-30 · 0.16.0, the dock's chat and Android (below); 2026-12-30 · 0.15.1, the owner of a copy is a tester (below); 2026-12-30 · 0.15.0, the first published release with the work of 0.14.0; 2026-12-18 · parity data from the formai-parity release; FB_ environment names and the /bench base path (below); 2026-11-03 · family repositories under nodemode-dev (below); the rebrand to FormBench (below); 2026-10-31 · .js, .mjs and .css keep their types on Windows (below); 2026-10-25 · LocalGuard refuses cross-site requests with no Origin (below); LocalGuard (below); the tracker as an output (below); tracker v5.x import; local first and MCP over stdio; the desktop engine; 2026-10-24 · formMCP and formskills by their registry names; scaffold: command registry, identity, events, models for every domain

## A linked GitHub account · v0.17.0 (app/submissions/github_link.py; app/submissions/site.py call more; app/engine/cmd_submissions.py linking, github.*, submissions.send, queue_dto; app/engine/settings.py KEPT; tests/test_github_link.py) {#github-link}

- The website's sign-in (`routers/auth.py`, GitHub and passkeys) needs a client secret and a public address. A desktop app has neither, so its page in Your settings could not work. That code stays for the web build.
- FormBench never talks to GitHub. formai.tools runs the device flow and answers with the account's number, its name and a note signed with a key only the site has. FormBench cannot make or read a note, and does not try: it checks its shape and hands it back. A changed copy of FormBench can therefore not claim someone else's name.
- The note is a setting in `KEPT`, beside the reviewer's: kept in the database, and never listed with the settings a person can change. It is not in the submission file, whose format is unchanged: a file can be passed on, and a note in it would be passed on as well.
- `proof_for` sends the note only when the name on the Submit card is the linked one. Sending it with another name would hand the site a name the person took out.
- `github.*` run from the window only and ask for the window key like `submissions.send`. The rate of `github.finish` covers a question every 5 seconds for a whole code.
- `github_checked` in the review queue is the site's answer, compared with the name in the file, never something the file says about itself.

## The dock's chat, installs and a session taken on · v0.16.0 (app/dock/chat.py; app/dock/programs.py; app/dock/terminal.py open_session, in_loop; app/routers/dock.py; tests/test_agent_dock.py) {#dock-chat}

- The shared dock module has had a chat, install buttons and an Ollama tab all along. FormBench had connected only its terminals, so the window showed a smaller dock than the other Form apps.
- The chat is Claude Code itself with `--input-format stream-json` and `--permission-prompt-tool stdio`: its questions arrive as events, and the answer of the person goes back on its standard input. An unanswered question is a no after ten minutes. `ask` is Claude Code's `manual`, `auto-edits` its `acceptEdits`.
- It reads FormBench's MCP server from the settings file in its own folder with `--strict-mcp-config`, so the person's other servers are not started for a chat about grades. FormBench's tools are allowed there; the engine still asks in the window for every change.
- `publish` may be called from the thread that reads the program. `terminal.in_loop` hands the event to the event loop, which alone touches the log and the listeners.
- Continue in Claude Code sends the conversation's id. It is checked against `SESSION_ID` because it becomes a word on a command line, and only Claude takes one.
- An install runs its maker's line from `agent_lookup.install_argv` in an ordinary tab, printed first. `_forget_after` drops the kept list of programs when the tab ends, so the button appears.

## FormBench on Android · v0.16.0 (formbench_android.py; app/core/config.py ANDROID; app/engine/stage_phone.py, cmd_stage.py place; app/auth/no_passkeys.py; app/routers/auth.py, android.py, dock.py _window; app/submissions/draft.py _here; requirements_android.txt; tests/test_android.py) {#android-engine}

- `FB_PLATFORM=android` is the one switch. The engine starts in a thread, so `uvicorn` runs without signal handlers and with `h11` and `wsproto`: `httptools`, `uvloop`, `watchfiles` and `websockets` have no build there.
- `webauthn` needs `cryptography` and a browser that offers passkeys; a WebView does not. `no_passkeys.py` has the names `routers/auth.py` imports and refuses.
- `stage_phone.py` answers with the shape `family.py` has, so the window needs no second list. An app opened there counts as running until Stop: Android tells no app what another one is doing.
- `stage.open` on Android opens the app again when it is already open, which is how the person gets back to it.
- `/api/android/outbox` holds what the page made (a CSV) until the save sheet has read it. It wants the window key, and the name may hold no slash.
- `platform.android_ver` is there from Python 3.13.
- The test runs the real start with a plain object in the place of the phone, on Linux. It was not run on a device.

## The owner of a copy is a tester, and a reviewer proves it · v0.15.1 (app/auth/local.py; app/auth/dtos.py; app/core/spa.py; app/core/agent_keys.py; app/engine/commands.py Spec.own, Ctx.owner, Ctx.require; app/engine/settings.py KEPT; app/engine/cmd_submissions.py reviews_who, reviews_setup; app/engine/cmd_system.py; app/engine/cmd_release.py; app/engine/cmd_report.py; app/social/polls.py; app/submissions/confirm.py; app/mcp_server.py; tests/test_submissions.py, test_modes.py, test_agent_confirm.py) {#owner-role}

- Every copy made its owner an admin, so everybody who installed FormBench saw Moderation and Admin. It gave nobody power over formai.tools, which checks the reviewer's signature on every request, but it said something untrue and offered pages that could only fail.
- `reviews.setup` signs the ordinary queue request and sends it. Only a 200 from the site makes the account an admin. `review_proof` keeps the login and the key's fingerprint, never the key. `settle` compares the two at every start, so another key at the same path, or none, makes the account a tester again. An admin from an older version has no proof and goes the same way.
- This is a label for the window, not a lock. Whoever changes their own database can make themselves an admin of their own copy, as before; the site still refuses them.
- `review_proof` is readable through `settings.get(db, ...)` but is not in `DEFAULTS`, so it is in no snapshot and `settings.set` does not know it. `settings.set` refuses `review_login` and `review_key`, since a new name with an old proof would be wrong.
- `own=True` lowers the role a command asks for to tester when `Ctx.owner` is true: `FB_LOCAL`, no token, no outside agent, the owner's own account, not banned. It is on what stays on this computer or is the owner's to send. It is not on `reviews.queue` and `reviews.decide`, on anything that edits grades, or on roles and settings.
- The owner may set the state of a report, since all reports in a copy are theirs, but not to Verified, which a maintainer gives.

## The MCP launch contract, and the same versions on a Mac · _unreleased (desktop_engine.py mcp_options; app/mcp_stdio.py summary, main; requirements_macos.txt; ../setup/agents.py manifest; tests/test_launch.py) {#mcp-launch}

- `formbench-engine run mcp` and `--mcp` fell through to the web engine, which prints to standard output and never answers MCP. Both now start the server like `mcp`. `agents/manifest.json` names `run mcp`, the contract's own form; the dock keeps `mcp`, which stays valid.
- `--check` prints `app`, `version`, `tools` (how many) and `transports` as one line. It builds the same list the server serves and does not run the start-up hooks, so it makes no data folder and no database.
- `requirements_macos.txt` had no versions, so a Mac build took whatever was newest that day and could ship something no test had seen. It now has the pins of `requirements.txt` without `pywinpty`. Each has a wheel for Apple silicon on Python 3.12 and 3.13. PyPI has no Intel wheel of `cryptography` after 48.0.1; formcompiler brings its own of 50.0.2, the version pinned here, so move the two together. An Intel Mac that installs from source without it builds the package, which needs Rust and OpenSSL.

## The newest version known is one answer · _unreleased (app/engine/cmd_parity.py products_list; app/parity/release.py lane_names; tests/test_scores.py) {#newest-version}

- `family.released` in the data was last read on 25 December, and 46 of the 47 apps have been graded at a newer version since. The board corrected that through `versions.standing`, the product list did not, so the start dialog filled in FormLit 0.64.1 beside a table that said 0.64.2, and a session was recorded for the wrong version. `products.list` now gives `release` from the same function. The window reads `release` before `family.released`.
- `lane_names` also names the products in `also_replaces`. They have no lane, so the page showed their ids: "Also used instead of rhino".

## Rows in force, a scope per session, and text before an outcome · _unreleased (app/parity/release.py in_force; app/testing/scope.py; app/testing/scores.py in_force, gap_rows, broken_rows, categories; app/testing/dto.py; app/engine/cmd_testing.py; app/engine/cmd_release.py release_refresh; app/submissions/draft.py; app/engine/cmd_submissions.py public_dto; app/models/testing.py scope_info, drafts, suggestion; app/parity/analytics.py checks, guided; app/mcp_server.py; tests/test_session_scope.py) {#session-scope}

- `scored` alone was taken for "all checks". On 2026.12.26 that is 4,492 rows: 145 retired and 3 reference rows too many, 61 Beyond rows (marked unscored because they are outside parity) too few. `release.in_force` is the one rule, 4,405 rows, and the gaps and broken leaderboards, the session scopes, the analytics' check counts and the MCP comparison table use it. `counted` stays what it was: parity only, for the community score.
- `sessions.start` handed back whatever session was open for the release, so a person who asked for Missing got the open Everything, and a row outside an open session was refused with 422. Now the scope decides: `same` compares what was asked for (`scope_info`), not the row list, so the same scope still resumes after the data changed. Another scope or another mode opens a session beside it. An agent's open session used to refuse the person with 409.
- `into` is for the Stage, which keeps one session while the person moves between grades. `joined` keeps the words of a scope as long as they are true and says `chosen` otherwise.
- Recording takes a row in force into the session instead of refusing it. Refused are only a row of another app and a row that is retired or reference, since nothing can be tested there.
- `renew_open` runs at start (after the release is loaded, before the owner is made sure of) and after a refresh. It gives open sessions from before this change the right rows, by `derive`: one that holds all parity rows in force was "everything". A row with a result or a draft never leaves a session, so `rows_total` may hold a retired row; the scope's `rows` counts only rows in force, or a file could say 79 of 78.
- `for_file` counts shipped rows only. A capability someone added on this computer is in force here, but the site does not know it. A session finished before 0.15.0 that held every row of its time lacks the Beyond rows, so it says `chosen` and not `all`. A reference row that has a result is sent, so it is counted in `rows` and `of` too: the checker refuses a scope with fewer rows than results.
- `_own_open` writes the session's row before it reads it again. SQLite takes the lock at the first write, and two notes saved at the same moment both read the old `drafts` and the later one won. The window sends several at once when a page goes away.
- `drafts` on the session holds the note and suggestion of a check without an outcome. A result with an empty outcome would have been simpler and would have reached every count, the verification and the submission. `sessions.finish` turns what is left into skipped results, because a suggestion is welcome on a check that was not done and must not vanish.
- `sessions.start` was limited to 20 an hour and the Stage calls it when it widens a session; it is 120 now. `sessions.jot` may run 6,000 times an hour: it is called while a person types.
- `probes` in the analytics no longer counts reference rows.

## A suggestion on a result and the scope of a file · _unreleased (app/submissions/submission_file.py MORE_KEYS, MORE_RESULT_KEYS, check_scope, _check_suggestion, suggestion_of, build; ../data/schema/submission.schema.json; tests/test_submission_file.py) {#suggestion-and-scope}

- Format version 1 is extended in place, because no site has taken a file yet. `suggestion` on a result and `scope` on the file are the only keys that may be absent; absent means none, and `null` is refused, so there is one way to say it.
- They have codes of their own, `suggestion` and `scope`, so the site and the window can say which part of a file is wrong.
- A scope counts whole numbers only (a JSON `true` is an int to Python), never more rows than the app has and never fewer than the file has results. The checker cannot know the real number in force; the site knows category ids and checks those.
- `build` drops an empty suggestion instead of refusing it: a person who clears the text has no suggestion.
- formai.tools copies this module byte for byte. Change both together.

## The agent dock's engine side · _unreleased (app/dock/terminal.py, programs.py, agent_lookup.py; app/routers/dock.py; desktop_engine.py leave; build_app, build_app.bat; tests/test_agent_dock.py) {#agent-dock}

- Terminals are routes behind the window key and not commands: a command is listed to agents and to the command line, and either could then open one. The page's cookie alone is not enough, because any program on this computer gets one by asking for the page.
- `agent_lookup.py` is the family's file, unchanged, with its docstrings; `setup/agents.py` holds its hash. It changes only as a whole new version.
- Text is kept and handed out in the event loop (`_take`), so a window that attaches gets the scrollback once and what follows once. FormLit keeps it in the reading thread, where a chunk can arrive twice.
- A write goes through a worker thread: a program that does not read blocks the write, and that must not stop the engine.
- `ptyprocess` and `winpty` are imported when a terminal opens. A checkout that was updated without installing again still starts, and says what is missing when somebody opens a terminal.
- `KEPT` names the settings a tab may see. Everything else that begins with `FB_` or `FR_` stays out, so a new secret is out without anyone remembering it. PyInstaller's own variables are out too: another frozen program started in a tab would take FormBench's unpacked folder for its own.
- The agent's MCP server is `formbench mcp` over stdio, the same as anywhere else, with no token and no way round the questions. A tab of the dock is not trusted more than an agent outside it.
- Codex takes the settings' names (`env_vars`) and not their values, because its settings go on the command line and a command line can be read by every user of the computer. The others read a file with mode 0600.
- `desktop_engine.py mcp` starts the server in a checkout, since a script's own folder is on Python's path; `PYTHONPATH` in the tab would have reached every Python program the person starts there.
- Claude Code gets `--allowedTools mcp__formbench`: FormBench asks for every change itself, and two questions for one act teach people to press yes.
- No install button: the dock would pipe a maker's script into a shell. The line is there to copy.

## An agent's change runs behind the window, and sending asks the person · _unreleased (app/routers/agents.py run_for_agent, confirm, _ask; app/mcp_stdio.py in_engine, gate, run; app/cli.py confirm; app/submissions/confirm.py; app/engine/commands.py confirmed; app/core/agent_keys.py CONFIRMED; app/engine/cmd_submissions.py owner_said_yes; app/engine/cmd_stage.py _approved; tests/test_agent_confirm.py) {#agent-confirm}

- The MCP server is a process of its own. An app it started belonged to that process: the window did not know it, could not stop it, and it ended with the agent. Now the engine asks, and the engine runs it. What an agent records also shows in the window at once.
- `stage.apps` is read in the engine when one runs, for the same reason: `started_by_formbench` is true only there. Without an engine it is read in the MCP process as before.
- An agent gets no claim link: `_local` stays false for it, only `_approved` is true.
- When the engine goes away in the middle of a run the agent is told that the outcome is not known (`CUT_OFF`), not that nothing happened.
- `submissions.send` and `reviews.*` were the owner's from the command line, and an agent with a terminal is on the command line. They now need `confirmed`. The check is in the command, so a new way to call it is refused until it asks.
- The window's own call is confirmed by the window key. The cookie does not count: `curl` gets one from the first page.
- `submissions.export` does not ask. It writes a file and sends nothing.
- The typed word is asked for only when standard input and standard error are both a terminal and the dock's mark is not in the environment. An agent that builds itself a pseudo-terminal gets past that; nothing on the same account can stop a program that wants to.
- The question for sending is built from `submissions.preview`, so it counts what would really go.
- `finish_test_session` with a log of 5,000 characters was refused before anyone was asked, while the skill promises 200 KB, and so was a note over 2,000 of its 4,000. A `note`, a `summary` and a `transcript` (`PROSE`) are now shown by their beginning, with the number of characters that follow. Only these three: they are words kept in the person's own session, and nothing of them leaves before the submit card has shown it in full. Any other argument that is too long to show is still refused, or a call could hide what it does behind its length. The beginning is halved until it fits, because a hidden character takes six when it is shown escaped.
- "Create a token with that scope" was added to every refusal with the word scope in it, also to the one that ends "do not retry" (`mcp_server.failure`). An agent on stdio has no token and must not look for one.

## Three sources, half points, 90 percent for a rank · _unreleased (app/parity/release.py lane_score, beyond_score, fit, place, scores, best_ranked, marks, mismatches, baseline_lane, standing_order; app/parity/merge.py MARKS, pick, with_marks; app/engine/cmd_parity.py marked; app/testing/scores.py; app/parity/analytics.py; app/mcp_server.py; tests/test_scores.py, test_parity_merge.py) {#three-sources}

- `lane_score`, `beyond_score` and `scores` work out what formai-parity's `tools/parity.py` works out: a starred grade is worth half its points, `pct_read` is the score with every point, and a lane is ranked from 90 percent of the rows. The constants have the same meaning there and here; change both or neither.
- `fit` reads a score without `coverage` as fully covered: the tracker's own scores and an older test fixture have none.
- `best_ranked` answers nothing when the Form app itself is unranked, so no sentence built on it can put an unranked app ahead of or behind anybody. The mean, the lowest and the medians count ranked apps only.
- `mismatches` compares only what the shipped file says about a lane, and the rank only where the file has `unranked`. A release from before the rule ranked a lane with 58 percent of its rows; the engine does not, and that is a rule and not a damaged file.
- A grade edited in FormBench gets its marks again from the sources the edit names, so an edit without sources has an asterisk. A comparison whose release has no marks gets none, or one edited cell alone would count half.
- A release that only adds or changes the marks asks no question under Data updates (`bare`). A row the person edited takes the new marks when the sources are the same, and otherwise counts as having none.
- `baseline_lane` by rule is written out and not counted over made-up rows, and a graded replaced product is the measure: it has no asterisk.
- `rankings.get` gives `rank: null` where an order cannot measure an app. Before, an app nobody rated shared a number with the others nobody rated.
- A proposal may carry `row-sources` and `row-note` and the support `maker` (`app/engine/cmd_release.py` OPS, SUPPORT, rule_of), because formai-parity's own tool does. Without them the owner could not send a proposal that only mends a row's sources.

## The engine stops when it is asked, also after a window was open · _unreleased (app/routers/events.py stream, _until_closed, _forward) {#events-stop}

- `/api/events` sent to a signed-in window and never listened to it. A closed window, or uvicorn closing the socket on SIGTERM, reaches the handler only as a message to receive, so the handler waited on its queue for ever, uvicorn waited for the handler, and the engine had to be killed. The stream now listens and sends side by side, and the first to see the close ends both.
- The desktop shell was not affected: it closes the engine's stdin, and `desktop_engine.leave` ends the process itself. `./formbench serve`, a service manager and the window tests send SIGTERM.
- Seen: before, still running 15 s after SIGTERM, with the window open and with it closed; after, stopped in 0.2 s both ways, with the application's own shutdown run (the stage's apps are stopped there).

## Submitting and reviewing benchmarks · _unreleased (app/engine/cmd_submissions.py; app/submissions/draft.py, site.py, signing.py; app/models/submission.py; app/core/config.py SITE_URL; app/engine/settings.py review_key, review_login; app/engine/cmd_system.py settings_set; app/core/agent_keys.py OWNER_ONLY; app/mcp_stdio.py OWNER_ONLY_REPLY; tests/test_submissions.py, test_submission_file.py) {#submissions}

- `submissions.export`, `submissions.send` and `reviews.*` ask for the owner as `parity.propose` does (`require_owner`) and for the window or the command line as `tokens.create` does. They are role and scope admin, which the MCP gate refuses before its parameters are read, and they are in `OWNER_ONLY`, so an agent never sees them. `export` is among them because the file with the person's name on it is the other way to submit.
- The commands take two parameters the contract does not name. `leave_out` is needed because the screen lets the person keep a result, a note or a picture back. `copies` is needed because the engine has no image library: the window redraws a picture that is too large or holds hidden details and passes the copy's attachment id.
- The submission's id is a UUID made from an HMAC of the session with the install's secret key, so the preview, the file and every retry carry the same one with nothing stored, and the site can tell a retry from a second benchmark. The version and variant bits are those of version 4.
- A connection that breaks after the bytes left may have delivered them. Those messages say so instead of "nothing was sent"; only a failed connect says nothing was sent. A 409 means the site already has this session's benchmark, so it is recorded as sent.
- The session closes its read transaction (`commit`) before the network call, so a slow site holds no database connection.
- What the site says is data: only known fields are read, text goes through `plain`, and an address is used only when it starts with `FB_SITE_URL`. A 401 from the site is passed on as 403, because the window answers 401 with its sign-in dialog. `FB_SITE_URL` must be https, or http on loopback for tests.
- `public_dto` passes `review: {by, at}` on for a verified benchmark, so the app page can say "Verified by nodemode-ai". It names only the two reviewers and leaves the reason out; before, the field was dropped and the page said "Verified" without a name.
- `submissions.list` is a read, yet it writes what it learnt: the state of sent sessions and which rows a review verified. A sent benchmark missing from the list becomes `gone` only five minutes after sending, because the site's instances refresh every 60 seconds.
- A decision signs the SHA-256 in `review_seen`, which is worked out here from the file the queue handed over, never copied from the site's answer. Without it a site that swapped the file after the reviewer looked would get a valid signature for something nobody saw.
- `at` in a signed request carries microseconds: the site refuses a request it has seen, and two queue requests in one second were the same bytes. The public list and the queue are given in parts with `next`; `submissions.list` reads them all (at most 50, and then it takes nothing back), the queue gives the window one part at a time because a part can hold 12 MB of pictures.
- The verified ones in the panel carry the notes the page already shows, so a proposal opened later starts from what the tester wrote. A note on one that is not verified is dropped even if the site were to send it.
- `ssh-keygen` runs in its own session (`start_new_session`, `DETACHED_PROCESS` on Windows) with `SSH_ASKPASS_REQUIRE=never`, so a key with a passphrase fails at once with a sentence about the agent instead of waiting on a terminal nobody sees. It uses the agent by itself when the agent holds the key. A frozen engine gives it the library path from before PyInstaller changed it.
- `review_login` is a setting beside `review_key` because the signed payload names the reviewer and a key does not say whose it is.
- A person's system comes from the session; its version and processor are filled in from this computer only when the session names the same system.

## Agreement is information, only a review verifies · _unreleased (app/testing/verify.py REVIEW, reviewed, unreviewed, _announce; app/testing/dto.py verification_dto; app/testing/scores.py community; app/engine/cmd_testing.py; app/auth/dtos.py stats; app/social/leaders.py; app/social/phrases.py; app/mcp_server.py) {#review-verifies}

- Methodology 1.2 reserves "verified" for a review by nodemode-ai or gbarnai. The `row_verifications` table stays and now holds four kinds of settled outcome by `via`: `consensus`, `agent`, `maintainer` and the new `review`. Only `review` reads as `verified: true`, so rows an older version called verified lose the badge with no migration.
- `verification.set` can no longer give a badge, and it cannot change a reviewed row; the review has to be taken back on the site.
- The community score still counts every settled outcome, now as `agreed_rows`; `verified_rows` counts the reviewed ones. `sessions.finish` returns both lists.
- Reputation (`result_verified`), the profile's and the leaderboard's verified results count reviewed rows only. Points given before stay.
- Activity kind `row.agreed` is new; stored `row.verified` entries that did not come from a review are worded as agreement. Bug reports keep their own rule: two accounts that reproduce a bug still verify the bug.
- No existing test encoded the two-tester rule, so none was changed; `test_two_testers_who_agree_are_information_and_only_a_review_verifies` pins the new one.

## A result says whether it was guided and whether its command was seen · _unreleased (app/models/testing.py Result.guided, Result.command_seen; app/engine/cmd_testing.py sessions_record; app/testing/dto.py result_dto) {#result-guided}

- A submission file carries `guided` and `command_seen` for each row, so a result has to hold them. Both columns are additive with a plain default, which `migrate.run` can add to an existing database; older results read as false.
- `sessions.record` takes them from the window only. They say what FormBench itself saw, so an outside agent, a token or the command line is refused when it sends either as true.

## The submission file · _unreleased (app/submissions/submission_file.py; ../data/schema/submission.schema.json) {#submission-file}

- One module holds the builder and the checker and imports nothing from FormBench, because formai.tools runs a copy of it on what anyone posts. Change both copies together. `build` ends in `check`, so FormBench cannot make a file it would refuse.
- Every key is required and unknown keys are refused; an absent note is `""` and an absent picture `null`. A key given twice is refused, because two JSON readers may each keep a different one.
- `digest` is over the parsed file written again with sorted keys, not over the bytes, so a file someone re-indented is still the same submission. It is what a review signs.
- Pictures: the type is read from the bytes, never from the name or the declared type, and a picture belongs to exactly one result. PNG must end in its IEND chunk and WebP must be at least as long as its header says, so a cut-off file is refused.
- `plain` (builder) removes control characters and the characters that turn text round; `check` refuses them, so a name cannot be shown as something else.
- The schema cannot say everything the checker checks (a row given twice, the SHA-256, the times' order); its description lists what is left.

## The replaced product, versions and first grades · _unreleased (app/parity/release.py baseline_lane, board_item; app/parity/versions.py; app/parity/analytics.py change_day, replaced, rivals; app/engine/cmd_parity.py, cmd_release.py; app/core/config.py) {#versus}

- `baseline_lane` is always counted here, from the rows in the database, so it is right for a release made before the field existed and after a local edit; only its label comes from the release. The rule is the methodology's: the parity rows are the baseline's own features, so it is full on them and none elsewhere. A graded baseline (FormMCP, FormWav, FormWeb) has its real numbers.
- `versions.current` prefers the formai.tools catalogue for Form apps and falls back to what the release says. The catalogue is read only by `parity.release.refresh`, on a person's press, and kept in `parity_release.family`, so the engine makes no request of its own. A catalogue older than the release is ignored. `behind` is null when either version is not a dotted number.
- A version that was graded is out, so an app's current version is never older than its graded one: `upsert_product` and `standing` take the newer of the two. The app records in a release are read less often than the apps are graded; FormLit was graded at 0.64.1 while its record said 0.62.0, and its page showed "0 verified on release 0.62.0" above four rows verified on 0.64.1.
- A history entry from untested is a first grade, not a change; an entry whose from and to are equal is neither. A move back to untested counts as lowered. In release 2026.12.20 that splits 5,893 entries into 5,185 first grades, 699 changes and 9 that changed nothing.
- `rivals` counts a baseline that is not a lane once per comparison, in `by_definition`, with no average.
- `rows.update` drops a cell's `support`: it described how the old grade was backed.
- New data is looked for at formai.tools/benchmarks first and at formai.wiki when that does not answer, so an install finds data whether or not the new page is up.

## analytics.get, the dashboards' one read · _unreleased (app/engine/cmd_analytics.py; app/parity/analytics.py) {#analytics}

- One visitor read returns the `Analytics` shape of the window's `src/engine/analytics-types.ts`, so the dashboards need no 47 `comparisons.get` calls. It reads the database (local edits included) through `release.comparison_doc`, so every app's parity, rank, Beyond, untested and rows are exactly the board's, and the totals' `rows` and `comparisons` are the board's sums.
- `totals.full` to `untested` count the Form app's own lane on its parity rows (scored, not retired), the same cells its parity score uses; `cells` counts every grade cell in every lane and section, so the two do not add up to each other.
- `apps` counts Form products in the registry (`overview.get` `total`); `comparisons` counts comparisons from the release.
- Categories are the product's `family.wave`; flows run wave to `form:<grade>` to `rival:<grade>` of the app's best rival (highest parity rival lane) on the same row, a missing rival cell counted untested.
- `series.grade_changes` counts the release's row history entries plus local `RowRevision` grade changes, per day; up and down compare untested, none, partial, full. First grades are in `series.first_grades` (`#versus`).
- Source age buckets are days before the release date, not today, so the answer holds for the whole release. Publishers beyond the top 30 are summed as Other.
- The previous release is the newest file in the release cache folder older than the loaded one, read with its SHA-256 check; its totals are kept in memory per path and digest. None there: `previous` and every delta are null.
- The cache key is a fingerprint (release version, digest, load time; row count and newest row change; newest revision; comparison, product and result changes; session count), read in one query (about 8 ms), so a release load, `row.updated` from any process (the MCP server included) or a test result recomputes it (about 400 ms). The `row.updated` and `release.published` hooks also drop it.

## The FormDirector licence in the notices · _unreleased (setup/notices.py ADAPTED, adapted_sections, _adapted_problems, INTRO; setup/licence_texts/adapted/FormDirector-0.14.1/; THIRD-PARTY-NOTICES.txt) {#notices-adapted}

- Installers carry only `LICENSE`, `NOTICE.md` and `THIRD-PARTY-NOTICES.txt`, so the FormDirector licence text has to be in the notices file for an installed user to find it. A new section kind, `adapted`, sorts first: `adapted: FormDirector 0.14.1`, its licence, source and commit, a note naming every FormDirector-licensed file, and the full text from `setup/licence_texts/adapted/FormDirector-0.14.1/LICENSE` (the canonical copy; `SOURCE.txt` says where it came from).
- `--check` fails when that section is missing or differs from what `ADAPTED` and the canonical text would write, when either stage folder's `LICENSE` is not the canonical text, and when a code file in `backend/app/stage/` or `frontend/src/modules/stage/` is not listed in `ADAPTED` (or a listed one is gone). The folders' notes (`README.md`, `HASHOUT_LOG.md`, `LICENSE`) and the empty `__init__.py` are not code. So FormBench's own code cannot slip into those folders, and a new derived file cannot ship unlisted.

## The /ranker redirect uses the raw path; webhooks are answered in place · _unreleased (app/main.py StripBase; ../README.md; ../build_app, ../build_app.bat, ../.github/workflows/ci.yml; ../.docs/wiki) {#ranker-raw}

- The 308 built its Location from the decoded path, so `/ranker/a%E2%82%ACb` put a non-Latin-1 character in a header and answered 500. It now takes `raw_path` (falling back to the quoted path), keeps existing percent escapes and quotes anything else, and quotes the query the same way.
- GitHub does not follow redirects for webhook deliveries, so `/ranker/api/hooks/...` is not redirected: the old prefix is stripped and the request reaches the same handler as `/bench/api/hooks/...`. The README tells the owner to move the webhook URL and the OAuth callback URL to `/bench`.
- `build_app`, `build_app.bat` and CI now set `FB_WINDOW_BASE` and `FB_WINDOW_OUT` (Vite reads both names); the wiki names `FB_` settings and the `fb-` ids and style sheets.

## Rankings, community scores and MCP resources follow the release's methodology · _unreleased (app/testing/scores.py counted, lane_score, best_rival, product_dto, community; app/mcp_server.py list_resources) {#scores-methodology}

- `rankings.get` and `best_rival` counted every scored row, Beyond (315) and Reference (46) included, and an untested cell as none, so 27 of 47 apps disagreed with `overview.get`. `scores.lane_score` now scores exactly as `Snapshot.scores` does: the release's `release.lane_score` (parity rows only, retired rows out, untested left out and counted beside) for a comparison that came from a release, the tracker's `importer.lane_score` for a tracker-only one. All 47 official scores match the board.
- The community score (verification.status, the comparison resource, rankings by community) counts parity rows only, not retired, scored; its coverage is over those rows.
- The MCP resource list read `official`, `baseline` and `alt_of` from `products.list`, which now returns the release's product records without them. It reads the board of `overview.get` instead: the parity score, rank and baseline name per comparison.

## parity.propose is the local owner's, branches from main and returns to where it was · _unreleased (app/engine/cmd_release.py require_owner, valid_checkout, rule_of, banned, parity_propose, base_of, head_of, write_proposal; app/engine/cmd_system.py settings_set) {#propose-owner}

- `role="admin"` let any admin or admin-scoped token on a hosted server commit into whatever folder `parity_checkout` named. `require_owner` now asks for `config.LOCAL` and the owner account (`FB_OWNER_HANDLE`, no token scopes) or the local command line. There was no in-command owner check to reuse: `agent_keys.OWNER_ONLY` only hides commands from outside agents, which it still does.
- `settings.set parity_checkout` takes text, needs the same owner, and accepts only a folder holding `.git`, `comparisons/`, `tools/apply_proposal.py` and `schema/comparison.schema.json`; an empty value clears it. `parity.propose` checks the folder again before every use.
- The checks mirror formai-parity's `tools/apply_proposal.py` `check` and the post-apply `validate.py` rules a proposal can break: grade needs row, lane, evidence and a grade, and sources unless the grade is `untested`; section needs row, reason and a section; field only the listed paths; source needs id, url, date_read and a kind in `SOURCE_KINDS`; no en or em dash or emoji anywhere, summary and not_checked included. The lists are copies; when formai-parity changes them, change them here.
- The data branch is made from `main` (or `origin/main` when there is no local `main`, with `--no-track`), never from whatever was checked out, so a second comparison's proposal on the same day no longer carries the first one's commit. The existing comparison is looked up on that base. On any failure the file is removed, the previous branch (or detached commit) is checked out again and a branch made by this call is deleted; on success the previous branch is checked out again, so `next` now reads `cd <checkout> && git checkout <branch> && formpr <title>` with every part shell-quoted. If returning fails the answer carries a `note`.

## Release loads keep community data · _unreleased (app/parity/release.py upsert_comparison, rename_product, refresh, boot, drop; app/parity/importer.py rekey_row, retarget, has_community; app/engine/cmd_release.py release_refresh; app/engine/cmd_parity.py, cmd_updates.py row.updated) {#release-keeps}

- A row that leaves a release is deleted only when nothing hangs on it. Rows with results, verifications, report links, grade proposals, revisions, or a vote, follow, comment, flag, attachment, activity, notification or reputation event aimed at `row:<id>` stay, marked `retired_in` the new version and placed after the release's rows; the database's cascades would otherwise wipe them when formai-parity renames a row without `legacy_id`. `shipped_rows` and `row_conflicts` are the merge's own bookkeeping and do not count. Retired rows drop out of every score.
- Renames now rewrite text targets too: `rename_product` moves `product:<old>` to `product:<new>` and `rekey_row` moves `row:<old>` to `row:<new>` in every table with a `target` column, in the same transaction. Where a unique key holds the target (a vote, a follow), an old entry whose twin already exists under the new name is dropped first, so the update cannot collide.
- Refresh loads the downloaded file inside a savepoint and writes it to the cache only after the load succeeded; database errors are caught like the rest and answer with `error`. At boot a cached file that fails to read or load is deleted with its `.sha256` and the next candidate (the bundled file) is tried, so one bad download is not retried on every start.
- `row.updated` carries `product` beside `row`, and a refresh that loads a new version also emits `release` with `version` and `previous`, so the window can drop its caches. The window may still derive the product from the row id's prefix.

## Parity data from the formai-parity release · _unreleased (app/parity/release.py; app/engine/cmd_release.py; app/engine/cmd_parity.py release_on_startup, products.list, comparisons.get, overview.get, verify_import; app/models/parity.py ParityRelease, Comparison.release, Row.section and the row columns; app/engine/settings.py parity_checkout; app/core/agent_keys.py OWNER_ONLY; app/cli.py; data/release/) {#release-data}

- formai-parity is now the one source of grades. FormBench loads its release file into the existing tables instead of growing a second store, so rows, proposals, test sessions, results, reports and the merge of local edits keep working unchanged. What the old model could not hold became columns: `rows.section`, `category`, `gap`, `probe`, `history`, `retired_in`; `comparisons.release` (the comparison without rows, scores and sources, served back as it came) and `release_version`; and the table `parity_release`, one row, holding the loaded release's metadata and all 243 product records. Only Form apps go into `products`; rivals are lanes, not things people test or report against.
- `beyond` stays filled (`section == "beyond"`) for code that still reads it; `cat` is the category's index, `category` its id. Row keys the model has no column for (`legacy_id` today) go into `extra` and come back out in `comparisons.get`.
- Lanes are keyed by product id. A comparison first loaded from the tracker has letter keys; before its first release merge `rekey_lanes` moves them by name (the form lane to the comparison's product) in `rows.grades`, `shipped_rows.fields`, `row_revisions` before and after, open questions and proposals, so the three-way merge compares like with like. All 22 migrated comparisons matched every lane by name. A lane no name matches keeps its key and drops out when the release does not carry it, unless it was edited here, which asks.
- Renames by alias: decision 1 keeps the website ids (`formportal`, `formdeck`) with formcompiler's (`formai`, `formslide`) as `aliases`. `rename_product` copies the product to the new id and repoints every foreign key to `products.id` and every `product_id` column, then deletes the old row; rows follow by `legacy_id` through `importer.rekey_row`. Targets written as text (`product:formai` in follows and activity) are not rewritten.
- Boot picks the newest of the bundled and cached files and loads it only when the database holds an older version or another digest; an equal digest skips reading the 6 MB file. The CLI runs the same step before every command because it does not run the app's start-up hooks. A newer database release (downloaded earlier, cache since removed) is never replaced by an older bundled one.
- Refresh is outbound only: `urllib` with a 20 s timeout, 64 KiB cap on `latest.json`, 64 MiB on the file. The file name must be `formai-parity-<version>.json` with the version `latest.json` names, so it cannot point outside `releases/`. A cached file with the right digest is reused instead of downloaded again. The load runs in a savepoint; any failure keeps the loaded release and answers with `error`, while `newest` still records what was seen.
- Scores are recomputed from the rows, never read from the file, so a local edit shows; `score_check.scores` keeps the release's own numbers for `parity.verify_import` (0 mismatches on an unedited database, the edited lanes otherwise). Grades gained `untested`; the tracker's `lane_score`, which counts anything not full or partial as none, still serves tracker-only comparisons. `best_rival` now looks only at `rival` lanes, so a graded baseline or reference lane is never called a rival.
- `overview.get` keeps the older keys beside `release` and `board`, so the window that is being rebuilt still paints until the new parity module lands. `products.list` returns the release records with `hue`, `group`, `status` and `sort` added for Form apps, for the same reason.
- `parity.propose` writes into the owner's formai-parity checkout (`parity_checkout`), never pushes, refuses a dirty tree, uses the checkout's own git identity (no `-c user.*`), reuses the day's branch when it exists and numbers files from 1. It is in `OWNER_ONLY`, so outside agents never see it. The proposal is validated against the schema's op list and keys only; formai-parity's `tools/validate.py` stays the judge.
- Tests adjusted for retired behaviour: `test_scores.py` reads lane scores under `parity` and recounts the release file instead of `data/parity/*.json`; `test_parity_data.py` counts the release's comparisons in `verify_import`.

## FB_ environment names and the /bench base path · _unreleased (app/core/config.py raw, pop, every setting; app/core/agent_keys.py; desktop_engine.py given, default; boot_backend, boot_backend.bat; ../formbench serve; app/main.py StripBase) {#fb-names}

- Every setting is read as `FB_<NAME>` first and `FR_<NAME>` when the new one is unset or blank. The fallback is for one release: drop the second lookup in `config.raw` and `config.pop`, `desktop_engine.given` and the two shell scripts after it ships. The claim code is popped under both names so neither stays in the environment.
- `desktop_engine.defaults` sets a default only when neither name is set, so an `FR_` value a person exported still wins over the frozen engine's defaults.
- The web base path defaults to `/bench`. While the base is not `/ranker`, any HTTP request under `/ranker` answers 308 to the same path and query under the new base, after LocalGuard has checked it. The desktop build uses `/` and is not affected. The window's Vite base and its `FR_WINDOW_BASE` and `FR_WINDOW_OUT` build variables belong to the window and are renamed there.

## Outside agents work as a tester and ask the window · _v0.10.2 (app/mcp_stdio.py gate, ask_window; app/core/agent_keys.py; app/routers/agents.py; app/engine/commands.py Identity.role_cap, check_params; app/mcp_server.py ann, hints_for, structured; tests/test_mcp_agents.py) {#outside-agents}

- The stdio MCP server used to act as the local owner with no limits, so an agent could reach admin commands, mint tokens and delete. It now keeps the owner's account (reports stay under the person's name) with the read, test and report scopes and a role cap of tester (`Ctx.role` returns the lower of the account's role and the cap, so moderator branches inside commands are closed too).
- `OWNER_ONLY` (tokens.create, tokens.revoke, passkeys.remove, passkeys.rename, comments.delete, roles.set) is hidden from the agent's tool list and refused with its own sentence, even through `run_command`. Commands above the cap or outside the scopes are refused before their parameters are checked, so an agent never learns more than that it may not.
- Every other write asks the window: the MCP process reads `agent/engine.json` (port, base path) and `agent/agent.key` (0600, a new key each engine run, written only when `FR_LOCAL`) from the data folder and long-polls `POST /api/agent/ask`. The window holds its own key (see #window-claim), and only that key reads `GET /api/agent/consent` and answers `POST /api/agent/consent/{id}`. Offers are deny, once, always; always covers that one command (one tool) for the engine's life and is not offered for a call made through `run_command`, whose id is free text. 90 s with no answer, or no window polling in the last 4 s, refuses. Agent names are never shown: clientInfo is self-reported.
- Known limit: the REST routes still sign any local caller in as the owner, so a local program can bypass MCP altogether.
- Hints go through `ann`, which refuses a missing title, a non-boolean hint, or read-only plus destructive. FormBench has no undo, so every write is destructive except `REVERSIBLE` (follow, vote, mark notifications read). Results carry `structuredContent` when they fit under the 60,000 character cap.

## The window key has no first-come claim · _v0.10.2 (app/core/agent_keys.py claim_ok, announce; app/routers/agents.py claim_window_key, check_args, describe_args; src-tauri/src/main.rs; tests/test_mcp_agents.py) {#window-claim}

- The desktop shell starts the engine with `FR_WINDOW_KEY_STDOUT=1`; the engine prints `formbench-window-key: <key>` once on its standard output at start, the shell reads that line (it never reaches `engine.log`) and sets the key in the page before any script runs, and `POST /api/window/key` answers 404.
- Started from source, the engine makes a claim code, keeps only its SHA-256, and prints `#claim=<code>` with the window address once, only when its standard output is a terminal. The claim route gives the key only to a body whose code matches (`hmac.compare_digest` on the digests); everyone else gets 403. The code works once: the stored digest is replaced after the first claim. A launcher that sets `FR_CLAIM_CODE` chooses the code (tests); the engine removes it from its environment and never prints it. `./formbench serve` sets `FR_WINDOW_URL` so the link points at the engine's own page. LocalGuard still refuses a Host that is not loopback before any of this runs.
- The consent question is checked before anyone is asked: argument names must be plain lower-case identifiers of at most 40 characters and must pass the command's own parameter check (unknown names, wrong types). Each argument is shown in full as JSON with control, format, separator, combining and blank-looking characters escaped (the plain space stays); a call whose arguments pass 2000 characters on one line or 8000 in all is refused instead of cut.

## A window that never polled is not open · _v0.10.2 (app/routers/agents.py window_live; tests/test_mcp_agents.py) {#window-live}

- `_seen` started at 0.0 and `window_live` compared it with `time.monotonic()`, which counts from boot. On a machine up for less than 120 s (a fresh CI runner) the window counted as open before any window had polled, so a write with no window waited 90 s for an answer instead of being refused at once. "Never polled" is now `None`, and only a poll makes the window live.

## Third-party notices · _v0.10.2 (app/core/config.py notices_path; app/routers/system.py notices; setup/notices.py, setup/notices_crates.py; tests/test_notices.py) {#notices}

- `THIRD-PARTY-NOTICES.txt` at the repo root holds the full licence text of everything the app ships, written by `setup/notices.py` on the model of formDAM's generator. Sections: `runtime` (the interpreter's `LICENSE.txt` and the PyInstaller bootloader, whose version is the pin in `requirements_desktop.txt`), `python` (the closure of `requirements.txt` and `requirements_macos.txt` over all three platforms, with extras followed, so `uvicorn[standard]` brings uvloop, httptools, websockets, watchfiles, python-dotenv and PyYAML, and mcp brings pywin32 on Windows), `npm` (production packages of `frontend/package-lock.json`), `font` (Inter in `frontend/public/fonts/`) and `crate` (every crate the `formbench` crate reaches in `src-tauri/Cargo.lock`, all targets). Identical texts print once at the end as shared texts.
- A package not installed where the file is generated (pywin32 on a Mac, PyInstaller outside a build) keeps its section from the previous file and says so on stderr. To add one fresh, put its wheel's `.dist-info` folder on `PYTHONPATH` while generating. A crate missing from the cargo registry is listed with its SPDX id and repository and a note; 33 crates publish no licence file and are listed the same way. `cargo metadata` is tried first; with `CARGO` pointing at a program that fails, the manifests in `$CARGO_HOME/registry/src/*/` are read directly, which writes nothing.
- `--check` fails when a pinned Python package's version differs, a shipped Python package has no section, an npm package, font or crate is added or removed, or a runtime section is missing. Transitive Python versions are not compared, because CI resolves them fresh. CI runs it in the test job.
- `/api/notices` serves the file as plain text (no-store, 16 MiB cap, 404 when absent). The frozen engine finds it in `sys._MEIPASS` (`--add-data` in `build_app` and `build_app.bat`, absolute so the spec folder does not change it); a checkout reads the repo root. The installers also carry it as a Tauri resource beside `LICENSE` and `NOTICE.md`.

## Shipped data merges into edited rows · _v0.10.2 (app/parity/merge.py; app/parity/importer.py upsert; app/engine/cmd_updates.py; app/models/parity.py ShippedRow, RowConflict) {#data-merge}

- Owner decision: a row that is in the shipped data and was edited here is merged, keeping local edits for fields the person changed and taking shipped values for the rest; when the same field differs on both sides the person is asked in the window instead of the engine choosing.
- The fields are the ones `rows.update` can change: `feature`, `baseline_note`, `sources`, `confidence`, `scored`, and one field per lane, `grades.<lane>`, holding the whole cell (grade and evidence), the same keys `apply_row` writes into `row_revisions`. Every other column follows the shipped data.
- The common ancestor is `shipped_rows.fields`, the row as the last loaded data had it, written for every shipped row on every load. Without one (a database from before, or a row first loaded before this) the ancestor is the row with each field's oldest `before` from its history laid over it; a row whose history starts with a creation (`before` empty, made here under an old `rNNN` id) has an empty ancestor, so every field both sides filled differently is asked.
- `pick`: equal sides, or an untouched local side, take shipped; an untouched shipped side keeps local; otherwise local stays and a `row_conflicts` row is opened. A later load updates that open question in place instead of adding another, and settles it when the clash is gone. While a question is open its field's ancestor is the question's `base`, not the newer `shipped_rows` copy, so loading the same data again, or later data that leaves the field alone, keeps the question open instead of settling it for the local side (`Known.asked`). A row whose fields all equal the ancestor skips the merge and is written exactly as before, so an unchanged database still exports the shipped tracker byte for byte.
- A shipped row the new data drops is deleted as before unless it was edited here; then it is kept after the shipped rows and asked with the field `row`. Keeping it (status `mine`) keeps it on every later load; taking shipped deletes it, its results going with it as before. A dropped row that comes back settles its question.
- `updates.resolve` takes shipped through `apply_row`, so the change is in the row's history and its events; keeping mine changes nothing but the question's status, and since the ancestor is now the shipped value the same data does not ask again. The list shows the row's current value as `mine`, not the value at the time of the clash.

## Additive schema upgrade on start and on ./formbench migrate · _v0.10.2 (app/core/migrate.py run; app/core/db.py create_all; app/cli.py migrate; formbench, formbench.bat migrate) {#schema-upgrade}

- `create_all` used to call `metadata.create_all` only, which creates missing tables but never adds a column to a table that exists, so a database made by an older install failed on the first query that named a new column. `./formbench migrate` ran `alembic upgrade head` with no `alembic.ini` and no migrations, so it could not help.
- `migrate.run` is the one step both use: create missing tables, then for every table that already existed add each model column it lacks (`ALTER TABLE ... ADD COLUMN`) and create each model index it lacks. Nothing is dropped, renamed or retyped; tables and columns the models no longer name stay.
- A column default the database can hold is written as its `DEFAULT` so existing rows get it: plain values as literals, `list` and `dict` as JSON text, `now` as the time of the upgrade. A non-null column with no such default is added nullable. SQLite refuses `REFERENCES` with a non-null default, so the foreign key clause is written only when there is no default. Primary-key and unique columns cannot be added to a populated table safely and are reported under `skipped`.
- Two processes (the window's engine and `formbench mcp`) can start at once; a column the other process added first counts as added, not as a failure.
- The report (`tables`, `columns`, `indexes`, `skipped`) is logged when anything changed and printed by `./formbench migrate`. Tests: `tests/test_schema_upgrade.py`.

## Family repositories under nodemode-dev · _v0.10.1 (data/registry.json; data/legacy/; data/parity/formhub.json, formmd.json, formpath.json; app/parity/importer.py FAMILY) {#org-move}

- The Form repositories moved to the team org nodemode-dev, so every repository link and the window's GitHub link read `github.com/nodemode-dev/...`. nodemode-ai is still the author: commit identity, tracker `by` fields, the MCP description and the reserved handle keep it.

## The rebrand to FormBench · _v0.10.0 (every module; data/registry.json; data/legacy/) {#rebrand}

- The app, its scripts (`./formbench`, `formbench_oc_install`), its crate, identifier (`ai.nodemode.formbench`), sidecar (`formbench-engine`), loggers, client header (`x-formbench-client`), MCP scheme (`formbench://`), database file (`formbench.db`), site id, registry format (`formbench-registry`) and localStorage keys read formbench. Words about ranking (the `ranker` kind, the tracker's legacy id `ranker`, `/ranker` base path, `ranker_group`) are not the brand and stay.
- The desktop data folder follows the identifier, so an install made before the rebrand keeps its data in the folder of the old identifier, copied over by hand if wanted.
- The passkey user handle is an HMAC over `formbench-webauthn-user:<handle>`; passkeys made before the rebrand no longer match and are made again.
- A database with reports or polls on the old site id needs those rows moved to `formbench`.

## .js, .mjs and .css keep their types on Windows · _v0.9.8 (app/main.py, the three mimetypes.add_type calls after the last import; app/core/spa.py serve reads guess_type) {#windows-mime}

Python's `mimetypes` takes file types from the Windows registry (`HKEY_CLASSES_ROOT\.js`, value `Content Type`) over its own table, and some installers and editors set `.js` to `text/plain`. On those PCs `spa.serve` sent the built window's scripts as `text/plain`, WebView2 refused every module script under strict MIME checking, and the desktop window stayed blank; macOS, Linux, dev mode (Vite serves the page) and Windows PCs with the default value never showed it. The three calls pin `.js` and `.mjs` to `text/javascript` and `.css` to `text/css`. They sit after the last import, not above the imports: a module that re-reads the registry while importing cannot undo them, and no import follows a statement (E402). They look redundant off Windows; keep them. Repro on a Windows PC: `reg add "HKCU\Software\Classes\.js" /v "Content Type" /d "text/plain" /f`, then launch the rebuilt app; restore with `/d "text/javascript"`. Checked here: with the table poisoned to `text/plain` for js, mjs and css through `mimetypes.init(files=...)`, the three calls return `text/javascript`, `text/javascript` and `text/css`; `py_compile` passes. Not yet run on a Windows PC.

## The family test suite · _v0.9.6 (backend/tests, backend/requirements-test.txt) {#tests}

- FAMILY_TEST_PLAN v0.3.2 section 5, formbench: F1, F4, F5, F9 from the family templates, plus the P1 tests the entry names. `conftest.py` sets a sandbox before `app.core.config` is imported (config reads `FR_*` at import): `FR_DATA_DIR` and `HOME` in a temporary folder, `FR_ENV=desktop`, `FR_BASE_PATH=/`, a copy of `data/` as `FR_REPO_DATA_DIR` (so nothing can write the repo's data) and a one-line window as `FR_STATIC_DIR`. The in-process client uses the engine's own origin, `http://127.0.0.1:8280`. The booted engines (desktop and production, `FR_SECRET_KEY` set) run uvicorn on free ports.
- Differences from the template: no `engine.json` (the app has none; F5 checks `formbench.db` and `uploads/` in the given data folder and nothing named formbench in the home), the version comes from `/api/health`, the websocket is `/api/events`, there is no outside-agent consent and the MCP server is stdio only, so F2 and F3 are not written (the plan's entry names F1 and F5). F9 also requires `strip = false` outright in `src-tauri/Cargo.toml` because Cargo strips debug info by default when the key is absent, and scans `build_app*` for `--strip`.
- `test_parity_data.py`: the comparison files agree with the registry; lanes are named and exactly one is the form app; every row grades only known lanes with full, partial or none. The one allowance is `unknown` on formsurface lanes `c` and `u` (54 cells the tracker never graded, scored as none); the test pins exactly those two lanes, so a third appearing fails. `parity.verify_import` reports 0 mismatches; an unchanged database exports the shipped tracker byte for byte.
- `test_scores.py`: `lane_score` on hand-counted rows; two synthetic comparisons inserted into the sandbox database and removed after (one behind its strongest rival, one ahead) checked against values worked out by hand, and the overview's built, rows, points, ahead and behind move by the hand-worked deltas; every shipped comparison's scores and strongest rival equal an independent recount of its data file.
- `test_modes.py`: `/api/config` answers in desktop mode (FB-016); the local owner is signed in by the window page; a cookie request without the client header is refused; foreign Host and Origin are refused in local mode; in production nobody is signed in, only `/api/public/` and `/embed/` answer the public origins, and nothing else is open cross-site.
- Not written: the plan's Alembic cases. The repo has no migrations (NOTICE: no migration uses Alembic yet; Contracts: the orchestrator generates one baseline at the end), and `./formbench migrate` has no `alembic.ini` to run against. Also not written: accounts and passkeys, the in-process MCP commands (P2).

## Local pages say the owner is signed in · _v0.9.6 (app/core/spa.py _tags) {#owner-meta}

- In local mode `spa._tags` adds `<meta name="fr-owner" content="admin">` (`local.ROLE`) to every page, so the window's `prepaint.js` can paint the signed-in top bar in the first frame on a first launch, when `localStorage` holds no session yet (ledger FB-172; the reasoning and the check are in `frontend/HASHOUT_LOG.md`). Production pages carry no such tag.

## LocalGuard refuses cross-site requests that carry no Origin · _v0.9.5 (app/core/local_guard.py LocalGuard._permitted) {#local-guard-g4}

- The family agent-stack standard, rule G4 (`AGENT_STACK_STANDARD.md` v0.2.0, owner decision D4, ledger FB-035, formai_dev sidecar). The entry below let a request with no Origin through once its Host was local, so a web page could still make the engine answer a GET by pointing an `<img>` or a link at `http://127.0.0.1:<port>/...`: browsers send no Origin on those, and any GET route with a side effect would run, as the signed-in local owner. Proven on formsculpt 1.18.6, where such a GET answered 200 and its side effect ran.
- Browsers label every request with `Sec-Fetch-Site`, and only a page on another site gets `cross-site`. So a request with no Origin is now refused when that header says `cross-site` (trimmed, case-insensitive). A request that carries an Origin is still decided by the Origin rule alone, and `same-site` is kept on purpose: a dev window on `localhost:5280` loading straight from `localhost:8280` is same-site, and no outside page can be same-site with localhost. `mcp_stdio` (in-process, no HTTP) and the CLI are not affected. The `skip` hook (`lambda scope: not config.LOCAL`) is unchanged, so a production deployment is untouched.
- Checked against the running engine (`FR_LOCAL=1`, built desktop window served through `FR_STATIC_DIR`): no Origin with `cross-site` 403 (also padded `Cross-Site`); `same-site`, `same-origin`, `none`, no header at all, and `cross-site` with the allowed Origin `http://localhost:5280` 200; `Host: evil.example` and `Origin: http://evil.example` still 403. In Chromium, a page served from `http://127.0.0.2:9902` with an `<img>` and a clicked link pointing at `/api/health` got 403 for both, shown in the engine log. The built window in Chromium under 4x CPU and network throttling: three shift runs of two loads each total 0.0148 (two shifts of 0.0074, the small shift FB-034 recorded) and the throttle run 0.0149, no errors, no 403 line produced by the window. One earlier cold run showed an extra 0.0833 shift on the first load of a fresh data folder; it did not repeat in five further runs. `mcp_stdio` initializes and lists 77 tools.

## LocalGuard: only this computer's own window and agents reach the engine · _v0.9.4 (app/core/local_guard.py, new; app/core/config.py window_origins; app/main.py middleware) {#local-guard}

- The family stabilization plan's Phase 3a (`FAMILY_DEV_PLAN.md` v0.4.2, formai_dev sidecar; ledger FB-032). CLAUDE.md says the desktop engine refuses any other host, but nothing did: `Host: evil.example:8280` on `/api/health` answered 200, so a DNS-rebinding page (a hostile name that resolves to 127.0.0.1 and sends its own Host) could call every route as the signed-in local owner (`FR_LOCAL` signs the owner in on every request): the command routes (`/api/commands`, 76 commands including parity grade writes, imports, tracker export, tickets, reports and API tokens), uploads, auth and the `/api/events` socket.
- LocalGuard is a pure ASGI middleware in front of every http and websocket scope, added after PublicCors and StripBase so it is the outermost layer. It refuses a Host that is not 127.0.0.1, localhost or ::1. An Origin, when present, must be one of `config.window_origins()` (the dev window on 5280 and its preview on 5281 as `localhost` and `127.0.0.1`, `tauri://localhost`, `http://tauri.localhost`) or exactly the engine's own origin, compared on parsed scheme, host and port, never by prefix, so `http://localhost.evil.com` and `null` fail. The desktop window is loaded from `http://127.0.0.1:<port>/` with a port picked at launch, so "own origin" is the request's own Host. Requests with no Origin (the CLI, Claude Code) pass once the Host is local. HTTP refusals answer 403 with a JSON detail; websocket refusals close before accept.
- It applies only while `config.LOCAL` is true (`FR_LOCAL`, the default outside `FR_ENV=production`), through the guard's `skip` hook (`lambda scope: not config.LOCAL`). A production web deployment is reached under its real name behind a proxy and serves `/api/public/` and `/embed/` to other sites (`PUBLIC_CORS`), so a loopback-only rule would take it down; it keeps sign-in as its protection.
- The MCP server is stdio (`mcp_stdio.py`, in-process, no HTTP), so the guard does not touch it.
- Checked against the running engine on 8280 (desktop settings: `FR_ENV=desktop`, `FR_BASE_PATH=/`, `FR_STATIC_DIR` the built window): `Host: evil.example:8280` on `/api/health` and on `/`, `Origin: http://evil.example`, `http://localhost.evil.com` and `null` answer 403; no Origin, the engine's own origin, `http://localhost:5280` and `tauri://localhost` answer 200. `/api/events` refuses a foreign Origin and a rebound Host (403) and opens for the engine's own origin, the dev origin and no Origin. `mcp_stdio` answers `initialize`. The built window (`FR_WINDOW_BASE=/`) in Chromium at 4x CPU and network throttling, hard reload: no page or console error, and no 403 in the engine log except the deliberate probes. Layout shift: 0.0149 on the throttled run, from `DIV.pv-ov-body.pv-await` (the pre-paint overlay body) moving once; the same element moves by the same amounts (0.0074, and 0.0833 on a first load with an empty data folder) on an engine started from HEAD without the guard on 8281, in alternating runs, so it is not caused by this change and was left alone.

## The tracker as an output · _v0.9.1 (app/parity/export.py, app/engine/cmd_parity.py parity.export_tracker and db_comparisons, app/parity/tracker.py _REVISION, ./formbench tracker) {#tracker-export}

- `parity.export_tracker` writes the parity tracker HTML from FormBench's grades (owner, family plan Q6). It uses a tracker as the template (the shipped v5.16, or `file`), so everything FormBench does not hold (each page's prose, layout, scripts, the overview) stays as the template has it, and writes into `exports/` in the data folder (or `out`).
- For each page it runs the same adapter the import uses on the template page, compares every cell with FormBench's row at the same position, and writes only the cells that differ (grade and evidence) back into the page's own data: `var D=` (rows, then `beyond` for the generic adapter), the `id="data"` JSON script (FormWeb) or `var ROWS=` (FormSurface). The literal is re-encoded in whichever of eight JSON styles reproduces it, so a rewritten page differs from the template only in its changed cells. That page's SCORES entry is recomputed from FormBench's rows (`importer.lane_score`).
- A page with no changes, and the PAGES and SCORES lines when no page changed, are left exactly as they are: exporting an unchanged database reproduces the template byte for byte (`same_as_template`).
- Not written, and reported in `pages[].skipped`: FormCut, whose rows are a JavaScript literal rather than JSON; a page whose data no longer has as many rows as the import read. Rows added in FormBench after the import have no place in the template page and are counted in `rows_not_in_tracker`. Static prose that quotes a score (a page's own summary sentence, the FormCel bottom line) is not rewritten; the scores each page computes from its data, and the overview's figures from SCORES, are.
- `db_comparisons` is the database-to-comparison conversion `parity.export` already did, moved out so both exports use it.
- Exported files are named `FormAI-Parity-Tracker-<revision>-formbench-<time>.html`; `tracker._REVISION` accepts that suffix, so an exported tracker imports again with its revision.
- Checked: unchanged database, byte-identical; one grade changed on FormVis, one cell and one page rewritten, the export re-imports with 0 mismatches, carries the change, and shows 47.5 of 50 on the overview and the page in Chromium with no console error; a change on FormCut is reported as not written.

## Tracker v5.x import · _v0.9.0 (app/parity/tracker.py, app/parity/importer.py, app/engine/cmd_parity.py, app/core/config.py LEGACY_TRACKER, data/) {#tracker-v5}

- `tracker.read` takes any tracker file: the revision comes from its name (`-v5.16.html`), falling back to v3.1; `LEGACY_TO_ID` knows txt, cel and the family tools (compiler, ranker, tray) and the group "Family tools" is `tools`, ordered after Other alts. The importer and the registry export stamp the file's revision instead of the v3.1 constant.
- The page adapters needed no change: on v5.16 the generic adapter and the five special ones read all 23 pages, and `parity.verify_import` reports 23 comparisons, 0 mismatches. FormSurface's ArmorPaint and Blender lanes carry `none: 0` in the tracker's own SCORES although their counts do not add up to n (17+20+0 of 50, 4+5+0 of 50); verify already recomputes `none` from n, full and partial when they disagree, and the imported rows give 13 and 41. The tracker's figure is the error, present since v3.1.
- `data/legacy/formai-products.json` is now FormPortal 0.50.1's `catalog/products.json` (same format), so summaries, identifiers and repositories of the 24 family apps are current; FormHub, which left FormPortal's catalogue, keeps its tracker description.
- `config.LEGACY_TRACKER` is the shipped v5.16; `./formbench import` (or `parity.import_legacy file=...`) rebuilds `data/registry.json` and `data/parity/*.json` from it, byte for byte the same on a second run.
- `seed_on_startup` also loads the shipped files when no comparison in the database has the shipped registry's revision, so an install made from older data moves to the new tracker on its next start (checked: a database seeded from the 0.8.0 data, 19 comparisons, comes up with 23 and 0 mismatches). It overwrites the grades of rows that exist in both, so grades edited in the app should be saved first, with `parity.export` (data files) or `parity.export_tracker` (v0.9.1, the tracker HTML).

## Local first · _v0.8.0 (app/auth/local.py, app/mcp_stdio.py, app/core/config.py LOCAL and OWNER_HANDLE, app/core/spa.py, app/main.py, desktop_engine.py) {#local-first}

- FormBench is single-user and local (owner, family plan Q7). `config.LOCAL` (`FR_LOCAL`, on unless `FR_ENV=production`) turns on a local owner: `local.owner` gets or makes the account `config.OWNER_HANDLE` (default `owner`) with the admin role, named after the computer's user; a startup hook (order 20) makes it before anything is served.
- The role is admin, not the maintainer role the plan named: the parity import and export commands are admin-only, and v0.9.0's tracker importer needs them; on one person's computer the owner is every role.
- `spa.serve` calls `local.sign_in` on every page it renders: with no valid session cookie it starts an ordinary session for the owner (method `local`). Nothing else about sign-in changes, so the window header requirement, `_cross_site` in the commands router and the same-site cookie still guard every command; a request without the cookie is still anonymous. `main.py` imports `app.auth.local` so the startup hook registers.
- `mcp_stdio.py` is what `./formbench mcp` always pointed at and was missing: it loads the commands, runs the startup hooks (database, seeding, owner), and serves `mcp_server.build` over stdio with every call dispatched as the owner (or as a visitor, read-only, when `LOCAL` is off). Each command runs in a worker thread, as the HTTP route does. Live events from MCP calls stay in that process; the window sees the change on its next read.
- `desktop_engine.py` now fills in its own defaults (`FR_ENV` desktop, base `/`, the data folder per platform, and the `data` and `window` resources found from the frozen program's place: `../lib/FormBench` on Linux, `../Resources` on macOS, its own folder on Windows), so `formbench-engine mcp` works when formMCP or FormPortal start it with no `FR_*` variables. `--collect-submodules mcp` is not used: it imports `mcp.cli`, which exits without its optional dependencies; static analysis finds `mcp.server.stdio`.

## desktop_engine.py · _v0.7.0 {#desktop-engine}

The entry point PyInstaller freezes into `formbench-engine` for the desktop app (`build_app`). It imports `app.main` after the shell has set the `FR_*` variables (`src-tauri/HASHOUT_LOG.md` lists them), since `app.core.config` reads them at import, and runs uvicorn in the same process. It refuses any host but loopback. With `FR_PARENT_PID` set it watches the shell by that pid (signal 0 on macOS and Linux; `OpenProcess` with SYNCHRONIZE and a zero wait on Windows) and exits within two seconds once it is gone, so an engine is never left behind. It does not watch its own parent: a onefile PyInstaller program is two processes, the bootloader and the Python process under it, so the Python process's parent is the bootloader, which outlives a shell that is killed. Found by running the AppImage under Xvfb at v0.7.0. `--collect-submodules app` is what lets `discovery` find every `cmd_*` and router module inside the frozen program (it walks packages with `pkgutil`), and `--collect-submodules uvicorn` the server's protocol modules, which uvicorn imports by name. PyInstaller is pinned in `requirements_desktop.txt`, kept apart from the engine's own requirements because the web engine does not need it.

---

## Org-navi-map

```
backend/
├── requirements.txt            pinned engine dependencies (Linux, EC2, Windows)
├── requirements_macos.txt      the same pins without pywinpty
├── oc_install(.bat)            venv plus pip install
├── boot_backend(.bat)          uvicorn on 127.0.0.1:8280 with reload
└── app/
    ├── main.py                 FastAPI app, lifespan, public CORS, SPA fallback
    ├── version.py              VERSION constant (bumped with package.json)
    ├── cli.py                  ./formbench cli, in-process dispatch as operator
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
- [app/parity/importer.py](#app-parity-importer)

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

The grades compare the Form apps row by row with named products from other companies, so FormBench is internal (IP review decision T3 a): reads need a signed-in account. A signed-out caller may still run `system.info`, `settings.get` and `account.me`, which the sign-in page needs; everything else answers 401 "sign in to see FormBench", which the window turns into its sign-in dialog. The archived v3.1 pages answer 401 too and are cached as private, and a signed-out event socket gets its `hello` and nothing more. `FR_OPEN_READ=1` (`config.OPEN_READ`, shown in `/api/config` as `open_read`) restores signed-out reads. Parameters are still checked before the gate, so a malformed call says what is wrong before it says to sign in.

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

Cookie-authenticated calls must carry `x-formbench-client` (a custom header forces a CORS preflight, which other origins cannot pass) and, when an Origin is sent, it must be FormBench's own. Bearer-token calls are not cookie-bound and skip the check.

## app/core/events.py {#app-core-events}

### app/core/events.py · audiences
- refers-to: app/core/events.py :: publish
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Events are public by default and carry ids and counts only. Notification and reputation events pass `audience`, and only sockets opened with that account's session cookie receive them. The window reconnects its socket when the signed-in account changes.

## app/parity/importer.py {#app-parity-importer}

### app/parity/importer.py · formMCP and formskills by their registry names (0.6.5)
- refers-to: app/parity/importer.py :: FAMILY, RENAMED, build_registry, upsert; app/parity/tracker.py :: LEGACY_TO_ID; app/engine/cmd_parity.py :: seed_on_startup; design/tokens.css :: [data-product="formskills"]
- kind: decision
- logged: v0.6.5 · 2026-10-24

The family plan (Phase 5, owner's Q5) gives formMCP and formskills one id, name, identifier and repository across formcompiler, FormPortal, FormTray and FormBench. The registry is built from the frozen v3.1 tracker and the frozen copy of FormPortal's old product list, which stay as they are; `FAMILY` lays the current facts over them (formMCP, `ai.nodemode.formmcp`, `nodemode-dev/formMCP`; formskills, `ai.nodemode.formskills`, `nodemode-dev/formskills`, with formcompiler's summaries), the tracker's legacy `skills` now maps to `formskills`, and the old `formskill` row of the product list is skipped. `alt_of` falls back to an empty string rather than null (the column is not nullable; formskills has no "alternative to"). `data/registry.json` was regenerated with `build_all` and `write_json`: only those two products changed, no parity file.

An existing database still holds `formskill`, and its legacy id `skills` is unique, so `upsert` first removes a renamed product's old row when the registry being loaded has the new id and the old row has no comparison; `seed_on_startup` now also seeds when an old id is present, not only on an empty database. Checked with the requirements in a scratch environment: a database seeded from the old registry (21 products, `formskill`), then started with this version (21 products, `formskills` and formMCP renamed, the same 19 comparisons and 1,507 rows), started again (no change), and a fresh database (the same).

## app/engine/cmd_parity.py and app/engine/commands.py {#comparison-cache}

### comparisons.get is built once per release and local revision; commands wait for a slot, never for a connection
- refers-to: app/engine/cmd_parity.py :: comparisons_get, comparison_key, build_comparison, build_lock, Snapshot.rows; app/engine/commands.py :: dispatch, slots, _run; app/engine/cmd_analytics.py :: analytics_get
- kind: rationale + gotcha
- logged: unify · 2026-12-19

Why 47 parallel `comparisons.get` calls stalled: each call built a `Snapshot`, which read every product, every comparison and all 3,543 rows of the release to answer for one product, then `comparison_doc` and the scores, about a second of CPU on the owner's machine, while its session held a pooled connection. The window runs each command on its own worker thread (40 of them), so 40 sessions asked a pool of 5 plus 10 overflow for a connection; the GIL serialised the work, the later callers waited more than the 30 s pool timeout and failed with QueuePool errors, and `analytics.get` waited on its build lock holding a connection too. Now: `comparisons.get` reads a cheap key (release version, digest and load time; the comparison's id and update time; its row count and newest row update; its source count and newest source id) and builds the comparison document, its release and lane names only when the key changed, one build per product at a time; the per-call parts (freshness, which counts days from today, and the open proposals, one joined query) are added to each answer. Both `comparisons.get` and `analytics.get` commit their read session before waiting on a build lock, so a waiter holds no connection. `dispatch` runs at most as many commands at once as the pool's base size, through a semaphore taken before the session opens, which leaves the overflow for the identity check and for routes outside the command layer; callers past that wait on the semaphore, not on the pool, so they can no longer time out. `Snapshot.rows` is read only when a command needs rows, so `products.list` no longer reads the whole release. Measured on the bundled 2026.12.19 release with 47 parallel calls: 7.6 s before, 0.6 s cold and 0.24 s warm after, no failures, and every answer equal to the old one; an edit to a row changes the next answer.
