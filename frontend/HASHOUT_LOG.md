# HASHOUT_LOG · frontend · FormBench

Living log of all comment content, explainers, rationale, TODOs and removed code for the window. Source files stay comment-free; everything they would have said lives here, indexed. Read this first, then edit code surgically.

Current build version: v0.17.1
Last updated: 2026-12-31 · 0.17.1, what GitHub's page will show (below); 2026-12-31 · 0.17.0, the GitHub page and the search on the left (below); 2026-12-30 · 0.16.0, the whole dock and Android (below); 2026-12-30 · 0.15.1, tester by default, the About window and the sidebar (below); 2026-12-30 · 0.15.0, the first published release with the work of 0.14.0; 2026-12-18 · review fixes to Browse, Maintain, the product list and the stage; the FormRanker names become FormBench names; Browse mode on the formai-parity release, Maintain mode; 2026-10-25 · Family tools; no sign out on a local owner, the desktop build of the window (below); 2026-10-24 · the brand's credit reads "by nodemode.ai"; 2026-10-12 · scaffold: shell, router, registry, UI kit, tokens

## What GitHub's page will show · v0.17.1 (src/modules/accounts/github.ts waiting; accounts.css .ac-gh-steps) {#github-place}

- GitHub warns with the place and address of whoever asked for the code. That is formai.tools, on Google Cloud in `us-central1`, so everyone reads Council Bluffs, Iowa. The owner asked what it was on his first try, so a tester would too.
- The line says to authorize only a code you asked for. The place cannot tell a real request from someone else's, because both come from the same server.
- If the site moves to another region, this line and `.docs/wiki/Benchmarks.md` have to change with it.
- `.ac-gh-steps` reserves the height of the step with the code, 13.25rem, and 17.75rem at 30rem and narrower, so the status line below stays where it is when a step changes.

## GitHub in Your settings, the search on the left, and the page that says it is drawn · v0.17.0 (src/modules/accounts/github.ts, settings.ts, accounts.css; src/modules/submissions/submit.ts, review.ts, types.ts, submissions.css; src/modules/prefs/panes.ts; src/modules/system/about.ts; src/app/core-views.ts, reveal.ts; src/main.ts; src/styles/fb-shell.css) {#github-page}

- The desktop app has a GitHub tab where the web build has Sign-in. GitHub and passkeys on that page belong to the hosted sign-in and did nothing in the app.
- "What is read and kept" stands above the button, so it is read before the choice and the code appears below it without moving anything.
- The panel is built once and its lines change in place. The headline holds its height, and the code's row keeps its size while the page waits for GitHub.
- The page asks again at the interval the engine names, and stops when the tab is left, the code runs out or GitHub refuses.
- The email field is hidden for the owner of a copy: nothing in the app sends mail.
- `.fb-topbar` has the search in the second column, after the menus, with the free space behind it. It stood in the middle column of three before.
- `revealWindow` tells the shell that the first page is there. In a browser and on Android there is no shell, and it does nothing.

## The whole dock, and the window on Android · v0.16.0 (index.html; public/prepaint.js; src/app/android.ts; src/modules/agent-dock/*; src/modules/menubar/*; src/modules/home/intro.css, view.ts; src/modules/stage/view.ts; src/modules/dashboards/rivals.ts, sources.ts; src/modules/submissions/submit.ts; src/modules/prefs/panes.ts; src/modules/accounts/settings.ts; src/ui/fields.ts) {#dock-and-android}

- `src/dock/` is not touched. `adapter.ts` now gives it the chat engine, installs, Ollama and the handoff, and names FormBench's own classes for selects, which had fallen back to the browser's look.
- The three top bar buttons carry `aria-pressed` from the dock's own `isShowing`. Below 900 px only the robot stays.
- A dock left open is drawn in the first frame: `prepaint.js` sets its side and size with the same limits as `sizes` in `adapter.ts` (45 % of the width, 900 px left for the page, 340 px at least). When one of the two changes, change the other: a difference moves the page once the dock's code has loaded.
- With the dock on the right the page is narrower than the window says, so Home's four numbers ask their container and not the viewport. The line under "Every app" starts with its usual text, because an empty one reserves one line where two are needed.
- On the right the chat's bar wraps. In one line its last button was cut off.
- `onAndroid()` reads `__FORM_PLATFORM__`, which the Android app sets before the page's first script. It hides the dock, Preferences' Agents, the reviewer's form, passkeys and tokens, and sends downloads through the save sheet: a WebView does nothing with a `download` link.
- `detectOS` looks for Android before Linux, since Android's user agent has both words.

## A tester's window, the About window, and the sidebar to the top · v0.15.1 (index.html; public/prepaint.js; src/app/router.ts; src/engine/session.ts atLeastOrOwner; src/modules/system/about.ts, system.css; src/modules/submissions/reviewer.ts, review.ts; src/modules/prefs/panes.ts; src/modules/menubar/commands.ts; src/modules/parity/release.ts; src/modules/reports/detail.ts; src/modules/social/views.ts; src/styles/fb-shell.css; src/modules/agent-dock/agent-dock.css) {#tester-window}

- The page's `fr-owner` meta now carries the owner's role, and `prepaint.js` believes it before anything it remembered. An older copy remembers "admin", and its first frame would have drawn Moderation and Admin and taken them away again.
- `atLeastOrOwner` is the window's half of the engine's `own=True`: a button that concerns only this computer shows for the owner whatever the role is.
- `reviewerForm` is used twice, in Preferences, Account and in Moderation, Benchmarks. In the Account pane it stands in a closed fold, because it is for two people.
- `aboutContent` is used twice too, in the About window and in Preferences, About. Opening one section closes the others. The window has a fixed height and a stable scrollbar gutter: it is centred, so with a height of its own content it jumped upwards each time a section opened.
- The page's title is still in the document as a visually hidden `h1`, for screen readers and `document.title`.
- The ten links and their icons were compared with FormPortal's, address for address and path for path. GitHub's carries `utm_source=formbench`.
- The folded rail shows three links at a time and scrolls, one icon per step, so the apps above keep their room.
- `.fb-sideapps` keeps at least two apps in view. With 7rem the last links of a 760 px high drawer were below its edge.
- The menus sent the Preferences a bare string where it reads `{category}`, so every entry opened the first pane.
- The router sends an outside link without a target through `window.open`, which the desktop shell hands to the system's browser.

## Typed words outlive the page, and one word for a missing feature · _unreleased (src/modules/testing/jots.ts leave, session.ts; src/modules/stage-bench/bench.ts openEarly, walk.ts; src/engine/client.ts lastCmd; src/ui/dom.ts setCoded, badges.ts, charts/lanebars.ts; src/modules/parity/store.ts, peek.ts, about.ts, dashboard.ts; src/modules/dashboards/; src/modules/submissions/review.ts; src/modules/social/widgets.ts; src/modules/stage/view.ts; tests/window/test_window.py) {#leave-and-words}

- A note waits 600 ms after the last key, and a reload within that time lost it. On `pagehide` each page sends what is waiting or on its way with `keepalive`, which the browser finishes after the page is gone. Nothing is marked as saved: a page that comes back from the browser's cache sends it again, and the same words twice do no harm.
- What `along` is recording is left out of that. The recording carries the words itself, and a second request could reach the engine first.
- The Stage opens its session at the first letter instead of with the first save, because a page that goes away has time for one request and not for two.
- The grade `none` read Missing in the start dialog and on the Stage and None everywhere else, beside a tester's own outcome Missing. People read Missing now. The data, the commands and the agents keep `none`. "None" stays where nothing is meant: no rival, no gap, no value.
- `setCoded` shows what stands between backticks as code. The data's steps and evidence are written for Markdown.

## Thirteen apps in one comparison, and the dock beside the Stage · _unreleased (src/modules/parity/columns.ts, product.ts, verdict.ts, beyond.ts, matrix.ts, versus.css; src/ui/charts/vs.css; src/modules/agent-dock/agent-dock.css; src/modules/submissions/submit.ts, submissions.css; src/modules/testing/session.ts; src/modules/home/intro.ts) {#many-lanes}

- FormCAD's comparison has 13 lanes, seven of them for reference. The columns ran far past the page and the names broke inside the word. With more than eight lanes the three tables leave the reference lanes out until "Show 7 more apps, for reference" is pressed; one press answers for all three. The bars at the top always show every app. FormWav has 16 lanes and gets the same.
- `--fb-more-x` draws a shadow at the right edge while there is more to scroll to. It is a background with `local` and `scroll` layers, so nothing listens to the scroll. The sticky head covers it there.
- The column minimums come from the longest name in the data, SOLIDWORKS, whose sort arrow now stands in the cell's own padding.
- "0 missing, 13 only in part" says only the part that is not zero.
- The guided walk beside a dock at the bottom had room for no step. The version field and the meter go while a check is walked there; both are back when the dock closes or stands at the right.
- After Submit the card shrinks by the whole list of results, and the page stood somewhere in the checklist below. The card is brought back into view.
- Home said what the median would be with three sources for every grade even where that is the same number.
- No page shows a score against an earlier score. History, Momentum and the dashboards count single grades raised and lowered, with first grades apart, so a comparison that gained rows cannot look like a loss.

## Which checks, and a suggestion on every one · _unreleased (src/modules/testing/test.ts, scope.ts, jots.ts, suggest.ts, propose.ts, session.ts, pick.ts, shared.ts; src/modules/stage-bench/bench.ts, walk.ts; src/modules/stage/view.ts; src/modules/submissions/submit.ts, review.ts; src/modules/dashboards/testing.ts; src/modules/home/data.ts; src/engine/analytics.ts) {#which-checks}

- `inForce` in `testing/scope.ts` is the engine's `release.in_force` once more. Everything that counts or lists checks uses it. `engine/analytics.ts` writes the rule out, because `engine/` imports nothing from `modules/`.
- The dialog's three choices share one box of fixed height that scrolls, so a change of choice moves nothing below it. It waits up to 2.5 s for the counts and the open sessions, so the list of open sessions is there in the first frame or not at all.
- A dialog action has to return `true` to stay open. The old start dialog returned `false` when the release was missing, which closed it and lost what was typed.
- `jots.ts` holds the note and suggestion of each check, for the checklist and the Stage alike. It sends 600 ms after the last key, one request at a time per check. `along` puts a recording into the same line, or an older note could arrive after a newer one. `fill` leaves alone what is unsaved or on its way: opening the session a first note needs brings back an empty note for that very check.
- A note can be emptied now. The checklist used to send an empty note as no note, and the old text came back.
- The Stage lists rows without steps too, or Missing would show 60 of 779 rows. A Missing row with nothing to open is asked as a question; its button records and goes on, since most answers are yes.
- The Stage goes on with its own session (its environment note says so), else with an open checklist of everything or of some grades, never with one of categories or chosen rows: that one the person narrowed on purpose. Whichever it goes on with takes in the checks the person moves on to; opening another session there emptied the marks on screen in the middle of a walk. When it goes on with a session of one grade and the person has not touched the filter, the filter follows.
- At 1180 px the Test table was wider than its place and cut the Checklist button off; the parity column goes there (it is on the board). Its Start column is 17.75rem at every width, what the two buttons and the plus need; with less the cell drew an ellipsis after them. The release column goes below 1436 px, where the full table no longer fits. The session bar names the scope now, so its key hint goes below 1280 px and its numbers never wrap.
- `propose.ts` is the row under a finished checklist. For a difference it proposes what the outcome implies, as before; where the person said the grade looks wrong it offers the choice of grade, because a skipped check implies none.

## The agent dock · _unreleased (src/dock/ from the family; src/modules/agent-dock/index.ts, adapter.ts, agent-dock.css; src/app/window-key.ts, agent-consent.ts; src/engine/client.ts; index.html; public/prepaint.js; src/modules/menubar/) {#agent-dock}

- `src/dock/` is the family's module, unchanged, with its own comments and rules; `setup/agents.py --check` holds it to its manifest. What FormBench needs otherwise goes into the adapter.
- The module opens a program by itself in two cases: at the page's load when the dock was open before, and when an empty dock is opened. Neither happens here. The stored state is set to closed before the module reads it, and FormBench's button and `Mod+J` open the dock with the seed `none`. That is why `isDockChord` answers false and the key is handled in `index.ts`; `passKey` lets it out of the terminal.
- The module and xterm.js are loaded at the first press, not with the page.
- The dock's place in the grid exists only while it is open, so a page that loads has no fourth row and nothing moves. The Stage gives up the dock's height at the bottom, or its page would scroll.
- `data-local` is set before the first paint from the page's own meta tag, so the button does not appear late. On Vite's own server there is no such tag and the config sets it.
- Every command carries the window key when the window has one: sending and reviewing need it.
- The permission dialog takes the focus itself and ignores its buttons for 0.8 s. It can open while the person types in the dock, and Enter or the space bar would have pressed a button.
- A question from the command line has its own title and words. "An outside agent asked" would be wrong when the person typed it, so it says what to do if they did not.
- The terminal's contrast is held at 4.5, because an agent's own colours are made for a dark ground and six themes are light.

## Three sources, an asterisk, two grades · _unreleased (src/modules/parity/stars.ts, beyond.ts, lanes.ts, verdict.ts, matrix.ts, peek.ts, compare.ts, board.ts, dashboard.ts; src/ui/charts/lanebars.ts, bargrid.ts, bands.ts, pairbars.ts, stacked.ts; src/ui/badges.ts; src/modules/testing/rankings.ts; src/modules/dashboards/; src/modules/home/) {#stars}

- A grade with fewer than three separate sources keeps its grade, has an asterisk and counts half. Every sentence about that comes from `stars.ts`, so a table, a tooltip, the row panel, an export and Home cannot say it in different words.
- Solid means counted, dotted means what the asterisked grades hold back. A bar of grades also has an outline and "35*" in it, so the starred part does not rest on colour. A None with an asterisk adds nothing to hold back, so its part of the bar is drawn once and the line under the bar gives the number of asterisks.
- Parity and Beyond stand side by side with a rank each and are never added. Beyond has its own section after Parity with its own bars and table (`beyond.ts`); the Extras column of the first chart is gone. An app without Beyond rows gets one line.
- `fit` (90 percent of the rows graded) decides everything that compares: rank, points from the app, the word "ahead", the closest rival, the tick in Compare, the first place on the board. An unranked product stands after the ranked ones, by coverage, and its share is drawn softer. A reference product is never called ahead either: the sentence over the category chart speaks of open rivals only.
- Ranked alone reads "The only one ranked so far" on the app's page and "1 of 1" in a table cell, where the sentence was cut; the tooltip has the sentence.
- An older release has no source counts. It then shows no asterisk, no dotted part and the older words for how a grade is supported (`supportLabel`). The asterisk's place in the legend and its line under a table are hidden while a comparison has no such grade (`anyStars`, `data-nostars`).
- The board's chart keeps the height it reserved when the bands turn out shorter, and reserves by the width at which they become a list: the table under it moved by 0.006 at 1440 px. The Sources page and Rankings start with the words and the column widths they end with, for the same reason.
- The board keeps the columns a person chose under `board-3`: the stored set of `board-2` named columns that no longer exist. "Graded" is there but hidden at first, since the table would cut names at 1280 px with it.
- On a phone the matrix gives a lane 7.5rem and Compare gives the app 8.25rem, because FormVis's Photoshop and FormSubstrate broke inside the word. The bar chart gives its names up to 160 px there for the same reason (`src/ui/charts/bars.ts`).
- `maker` is a third way a grade can be settled: the maker's website, manual and code agree and nobody else was asked. The Sources page counts it beside the other two and leaves it out of the legend while a release has none.
- The About texts no longer speak of comparisons without a replaced product: since release 2026.12.26 every one has it.

## The sidebar can be lent · _unreleased (src/app/shell.ts lendSidebar, setupFold) {#lend-sidebar}

- `lendSidebar(true)` shows the rail without writing the person's choice to storage, and `lendSidebar(false)` gives the sidebar back unless they folded it themselves meanwhile. The Stage uses it while a guided benchmark runs (`src/modules/stage/HASHOUT_LOG.md#walked`). The fold button's label follows the attribute through an observer, since it can now change without a press.

## Nothing cut off at 1280 px · _unreleased (src/ui/table.ts cols; src/modules/testing/pick.css, rankings.css, rankings.ts; src/modules/parity/dashboard.css, dashboard.ts; src/styles/fb-shell.css .fb-topbar; src/app/router.ts) {#narrow}

- FormBench's own first size is 1280 px. There the last column of three tables hung out of the window: On the stage and Checklist on the Test page, the version in Rankings, the date on the board. A column's width is now `var(--col-<key>, <its width>)`, and each page gives a narrow window its own set, chosen so the sum fits the 948 px beside the sidebar. The Test page drops Release there, which the Stage shows; the version's note stands under the number.
- In a comparison's first chart "15 of 15" broke over two lines under Extras (`src/ui/charts/vs.css`). The column is 4rem wide and does not wrap.
- The top bar gave the search box 560 px and cut the page's name after two words. At most 400 px below 1360 px.
- Home said the median app covers 80.7% and the overview 80.3%, because one left out the apps that replace no single product and the other did not. Both now take the apps that have one, and say how many.
- "0 of 47 apps, a newer release is known" read as its opposite. With none it now says so in words.
- The board's eight columns cut FormMorpheus and FormPublisher at 1440 px, so the list layout holds up to a container of 76rem (`src/ui/charts/vs.css`).
- A comparison without Beyond rows said "0 features Photoshop does not have", which was never asked. It now leaves that line, the Extras column and their sentence out (`src/modules/parity/verdict.ts` hasExtras).
- A short version keeps what sets it apart (1.0.0-beta4, 17.1v3), and "ACE-Step-1.5 v0.1.8" gives 0.1.8 (`src/modules/parity/lanes.ts` shortVersion).
- Links and texts name formai.tools/benchmarks. formai.wiki is off and stays only as the engine's second address for data.
- On an app's page "2nd" ran into the words beside it, since only 1st had been seen. The figure's column is 3.5rem wide (`src/modules/parity/versus.css`).
- An app with open rivals only had a lone full stop under "Where it is ahead" (`src/modules/parity/verdict.ts`): its extras were counted only against a replaced product. They are now called features beyond the shared rows.
- Home said 31 apps "cover more than every open rival", though a shared first place counts among them. It says at least as much.
- Rankings waited for its rows without a word; it says Loading the rankings after a moment, as the board does.

## Submit card and review panel · _unreleased (src/modules/submissions/; src/app/registry.ts submitBenchmark; src/modules/testing/session.ts prepareSubmit, placeSubmit; src/modules/system/about.ts) {#submissions}

- `submitBenchmark(sessionId)` paints what `submissions.preview` answers and nothing it worked out itself, so the card shows what the engine would send. A change of a box asks for the preview again after 120 ms; Submit and Save are off until the answer is there.
- The site shows "A tester" until a reviewer has verified the benchmark and the name with the badge, and leaves out a system version or processor that is not at most 20 letters, digits and dots. The card, the review panel, About, the wiki and the command say the same. The System line says what the page will show when it differs (`shownSystem`); the file still carries the full text for the reviewer.
- The name is remembered from the last time but never filled in from the account, whose display name is the computer's user name: it should not reach a public page without the person typing it.
- Smaller copies: drawn on a canvas, which drops EXIF, XMP and text chunks, as WebP, or JPEG where the webview cannot write WebP (WKWebView). The target per picture is 5.6 MB shared over the pictures that go, since base64 adds a third to the 8 MB file. The first side and quality that fit are kept. A picture that cannot be copied is unticked and says so.
- The rows sit in a box of fixed height, so the form under them does not move when they arrive. The session page waits for the card's `fb:ready` (at most 800 ms) and puts the card and the rows on screen in one frame, because a sent benchmark's card is much shorter than the form.
- Pictures in the queue are `data:` addresses in the queue's answer; they open in a dialog because a page may not navigate to one.
- The queue loads only on a press: it signs with the reviewer's key, which may blink for a touch.
- When the site refuses a benchmark (422, 403) the card does not suggest dropping the file on the page, which would refuse it for the same reason. It still does when the site cannot be reached.
- After a decision the card keeps Take it back, for a rejection too: a rejected benchmark leaves the queue and the public list, so the open card is the only place left to undo a wrong press.
- `parts.ts` puts the base path on a picture's address itself: `new Image()` is not in the document, so `base.ts` never sees it, and a thumbnail whose address `base.ts` had rewritten was loaded again on every patch under `/bench`.
- The session bar fills and appears in the same frame as the rows (`is-waiting`), because its columns moved when the app's name arrived (layout shift 0.004 on a reload). On a closed session it scrolls away (`is-closed`): it has nothing left to press and it covered the Submit card.
- A proposal that lowers a grade also writes the row's gap ("Why it falls short"), filled from the present gap or the evidence, and one that raises it to Full clears the gap: formai-parity's `apply_proposal.py --check` refuses a row that is behind a rival and has no gap.
- The proposal's source is of kind `review`, the nearest in formai-parity's list to a person's own test run.

## "Verified" only after a review · _unreleased (src/modules/testing/, src/modules/system/index.ts, src/modules/accounts/profile.ts, src/engine/types.ts) {#review-verifies}

- A row two testers saw the same way shows "2 testers saw the same" as a plain pill; the shield and "Verified" appear only when the engine says `verified`. The shield icon left the places that meant "tested": the rankings' tester column, the finished sessions and the community panel. The rule is in `backend/HASHOUT_LOG.md` (`#review-verifies`).

## The replaced product in every chart and table · _unreleased (src/modules/parity/product.ts, verdict.ts, matrix.ts, compare.ts, board.ts, lanes.ts, testers.ts, peek.ts, page.css, versus.css, compare.css; src/ui/charts/lanebars.ts, bargrid.ts, pairbars.ts, bands.ts, dumbbell.ts, vs.css; src/ui/format.ts) {#versus}

- The app page is `product.ts`; `apppage.ts`, `appcharts.ts`, `comparemode.ts`, `apppage.css` and `browse.css` are gone, and the sections below that name them describe what they replaced. Its order is the order of a reader's questions: how close (one number and a bar of grades per product), where it falls short, where it is ahead, which parts are weak, then every row. The old Dashboard and By grade views are folded into that order; `?view=dashboard` and any other unknown view open the page as it is, so old links still work.
- `lanes.ts` is the one place that decides what a lane is. `laneKeys` puts the Form app first, the replaced product second, then the open rivals by parity, then the rest. A `derived` lane has no cells in the data, so `gradeAt` answers for it from the section (full on parity rows, none elsewhere); it is hatched rather than coloured in every chart and "by definition" stands beside it. It has no rank, no version check and no Edit button.
- `replacedName` is empty for a rivals-only comparison. The release still carries a label there ("No baseline (rivals only)"), which had reached sentences as if it were a product.
- Grades are a circle and a word: full, half, empty, dashed. Colour alone does not part partial from none for every reader.
- Missing first is the default order because the table is read to find what an app lacks. A press on a column head sorts by that product, worst grade first.
- Tester results come from `submissions.list`. An engine without that command answers unknown command, and the block stays hidden for the rest of the visit. The mark on a row sits in the Form app's cell, out of the flow, so its late arrival moves nothing; the block with the words (what a tester saw, our grade, Awaiting review or Verified by a reviewer) is last on the page for the same reason. A pending result has the test icon, never the verified one. The reviewer is `review.by` as the site sends it, and only nodemode-ai and gbarnai are named.
- The peek opens on the grades; section, category and row id moved to its end. "Probe" and "Gap" are headed "How to check it" and "Why it falls short"; Maintain keeps the data's own words. A row with no gap shows that block only in Maintain.
- `/compare` opens on every paid product with the Form app used instead of it, because visitors know the product they have, not the Form app's name. `?app=` and `?lanes=` open the side by side, counted again over the rows all chosen products have a grade for. Until its data is there the controls and the stage are invisible but in place.
- `bands` replaced a bee swarm: 47 dots needed a hover to be named, and a column of names per ten points needs none.
- `parseTime` read a time with a negative offset as invalid, and a bare date was shown in local time, which is the day before in the Americas. Bare dates format in UTC now.

## Dashboards that say what they count · _unreleased (src/modules/parity/dashboard.ts; src/modules/dashboards/*; src/ui/dashkit/dashkit.css; src/ui/charts/charts.css, dumbbell.ts) {#dash-honest}

- "Grade changes 5,893" held 5,185 first grades and 9 entries that changed nothing. `series.first_grades` is its own figure now, and `grade_changes` holds the 699 that replaced a grade. Percent deltas are gone: nearly all of the data is from two days in December 2026, so a rate against the days before said nothing.
- The overview lost its donut, histogram, fewest-sources and source-kind cards; the board's bands and the Sources page say the same with names on them. What is left is the three-way comparison, the grades per app, then what the grades rest on.
- Figures have no box. Eight boxed numbers in two rows read as decoration; a rule above each keeps them apart, and captions reserve two lines so a longer one arriving later moves nothing.
- Chart text is the interface font. The label width estimate (`CHAR_W`) was taken from the mono face and is wider than the interface font needs, so it never lets labels collide. A dumbbell row can carry a `short` label, used when the long one would take more than a third of the width.
- The rival's dot is a ring and the Form app's is filled, so the pair reads without colour.
- Raised and lowered use the grade colours on every page; History had them in the accent and blue.

## Pick an app to test · _unreleased (src/modules/testing/pick.ts, pick.css, test.ts, rankings.ts) {#test-pick}

- 47 cards with two score boxes each became one table: what the app is used instead of, its newest release, how many checks it has, your last test and the two ways in. An open session turns Checklist into Continue. `test.ts` keeps only the start dialog (`openStart`), which `?product=` still opens.
- The rankings' side lists show only when they hold something. "Most wanted gaps" had listed six features nobody voted for, because the engine fills the list with ties at zero.

## Preferences > Stage: send my theme to framed apps · _unreleased (src/modules/prefs/panes.ts; src/modules/stage-bench/theme-follow.ts) {#stage-theme-pref}

- The Stage pane gains a Theme group with one switch, "Send my theme to apps on the Stage", on by default. It reads and writes `formbench-stage-theme` through `theme-follow.ts` and does not import the FormDirector-licensed `modules/stage/` code. Why the Stage sends the theme and what it carries is in `src/modules/stage/HASHOUT_LOG.md` (`#director-0160`).

## loadAnalytics and its fallback · _unreleased (src/engine/analytics.ts, src/engine/analytics-types.ts) {#analytics}

- `loadAnalytics()` reads `analytics.get` once and keeps it per release version until a `release`, `row.updated`, `comparison` or `session` event, which drops it; the next call fetches again. `analytics-types.ts` is the data-viz contract's text, byte for byte.
- An engine without the command (404 or unknown command) gets the same shape built here from `overview.get`, `products.list` and `comparisons.get`, with the engine's rules (board order, wave categories, flows, source ages from the release date, top 30 publishers, rounding with `toFixed(1)` like Python's `round`). It cannot see the previous release, so `previous` and the deltas are null; testing has the session count only.
- The fallback fetches comparisons 4 at a time: 47 at once exhausted the engine's database pool (5 plus 10 overflow, 30 s timeout) and failed with a 500.

## The comparison page as a form.md database · _unreleased (src/modules/parity/apppage.ts, apppage.css, appcharts.ts, peek.ts, comparemode.ts) {#apppage-database}

- `/compare/:product` follows form.md's database page: breadcrumb, title, tag chips (status, method, data version, the app's category from `overview.get`'s `wave`), "Edited N days ago" from the newest `tested` date, then lane cards and a view strip with Filter, Search and More on the right.
- The overview is asked for only after the comparison has painted. Asking for both at once made the comparison wait behind the slower `overview.get`; the category chip sits last in its row, before the right-aligned "Edited" text, so it can appear later without moving anything.
- Views: Table (flat rows with a Category column), By category (category group rows, no Category column), By grade (a board of the Form app's grade: Full, Partial, None, Untested) and Dashboard (dashkit KPI cards, grades per lane, the Form app's donut, parity by category, grade changes per day). The view is in `?view=` (Table has none). Parity, Reference and Beyond stay as sections in the first three views.
- Row and card nodes are made once per row and kept; filters, search and sort hide and reorder them with `keyed`, and the category group rows are cached, so switching views never rebuilds a row. The board is built the first time By grade is chosen, the dashboard the first time Dashboard is.
- Filters: section, category, the Form app's grade, lanes that differ (two or more different grades among graded lanes), probes only, gaps only; search matches the feature, its note, the category and the row id. Sort lives under More (category order, A to Z, Form app grade either way, lanes disagree most).
- A row opens in the peek (`peek.ts`), a fixed panel that slides in from the right under the top bar: properties, every lane's grade, evidence and sources, the gap, the probe with "Test this in the Stage" (`/stage?app=<product>&row=<row id>`; the stage reads `app` today, `row` is for the stage owner), row sources, history and the `row.panels` contributions (rebuilt only when the row changes). `?row=` opens it and is written with `replaceState`, so Back is not spent on rows; Escape, the close button and a `?row`-less entry close it; up and down step through the rows the current view shows. A release reload updates an open peek in place, or closes it if its row is gone.
- Maintain is the same peek in edit mode: the `fb-mt-only` controls (Edit per lane, Gap, Probe), an "Editing" chip and the changes pending on that row. The proposal tray is unchanged.
- Charts are hand-built SVG in `appcharts.ts` with the DATAVIZ Chart API shapes (`donut`, `bars`, `stackedBars`, `sparkArea`, `legend`, plus `diverging`), so the lead can swap them for `src/ui/charts` at merge. Bars stretch with `preserveAspectRatio="none"` and keep all text in HTML. The main series colour is `--fb-dash-primary` (the kit's, series 1, the theme's accent); grade colours read `--fb-grade-*` with the `--fb-full`, `--fb-part`, `--fb-none` fallbacks.
- `/compare`: lane chips in form.md's tag style and a diverging bar chart of the first two chosen lanes' parity difference per category, over the rows they share; a row's feature links to its peek on the app page.

## Chart library · _unreleased (src/ui/charts/index.ts, core.ts, spark.ts, bars.ts, stacked.ts, donut.ts, lines.ts, histogram.ts, dumbbell.ts, legend.ts, charts.css) {#charts}

- Every chart is `(host, opts) => { update(opts), destroy() }` over hand-built SVG, as DATAVIZ.md asks. `sparkArea`, `bars`, `stackedBars`, `donut`, `lines`, `histogram`, `dumbbell` and `legend` live here; `sankey` belongs to the Flows page and lives in `sankey.ts` beside them (index.ts re-exports it once that file is merged). Look follows form.md: dashed grid, small mono axis labels, rounded data ends (4px, top only on a stack), smooth monotone areas with an end dot, a donut with the total in the middle and percentages on the ring, 2px surface gaps between stacked segments and slices.
- Size: `opts.height` is written on the chart's root before anything draws, and the plot takes the rest after an optional legend; the SVG sits absolutely inside, so data arriving never moves the page. A ResizeObserver on the plot redraws on size change, inside the observer callback (before paint), so no frame shows the old geometry.
- No rebuild: `update()` and resizes re-use the same nodes (`pool` keeps one child per mark and only writes attributes that changed). Hover never touches the SVG geometry: the hover band is an HTML layer moved by `transform`, the tooltip is one HTML node per chart whose text nodes are patched in place (characterData, not childList), and only the `data-on` flag moves between marks. Dimming the other marks is turned off past 60 bars, because restyling hundreds of paths on every move costs a repaint of the whole SVG. Pointer moves are coalesced to one per animation frame.
- Keyboard: the SVG is focusable; arrows walk the marks (up and down for horizontal charts), Home and End jump, Escape hides the tooltip. Every chart writes a visually hidden table with the same numbers and an `aria-label` summary.
- Colours: the themes own `--fb-series-1` to `--fb-series-6` (series 1 is the accent), so charts.css only defines `--fb-series-7` to `--fb-series-10` and the `--fb-grade-*` tokens, under `:where(:root)` so any theme value wins whatever the stylesheet order. Light values sit under `:where(:root[data-mode="light"])`. Series keys `full`, `partial`, `none` and `untested` (also `x:full` and so on) always take the grade tokens, so a grade keeps its colour whatever its position. 7 to 9 (magenta, lime, sky) were checked with the dataviz validator as adjacent pairs after the theme's teal (CVD and normal-vision floors pass in dark; light passes except the theme's own teal beside magenta). 10 is the neutral "Other" grey; red is left out on purpose so it never reads as the "none" grade. The chart's primary is `--fb-series-1`, the accent: a theme or accent choice (Violet Haze with Lilac gives the form.md purple) changes every chart at once.
- Axis text width is estimated at 6.7px per mono character rather than measured, so layout never reads the DOM while drawing. Category labels are thinned to every n-th so they never overlap; horizontal charts clip long labels with an ellipsis to at most a third of the width.

## Preferences: FormDeck popout with a wire · _unreleased (src/modules/prefs/; src/app/agent-consent.ts alwaysAllowed) {#prefs}

- Two floating panels in `.pf-root` (prepended to `#fb-overlay-root`, so dialogs opened from inside, such as Revoke token, stack above it at the same `--z-overlay`). The left panel lists the seven categories; the right panel holds one category. An SVG cubic wire runs from the selected category's port to the right panel's header port. Positions live in JS (`pos`), set with the `translate` property, so the open and close animation can use `scale` and `opacity` without fighting the drag. Geometry is read from `offsetTop` and `offsetWidth`, not `getBoundingClientRect`, so it stays right under the interface-size `zoom`; pointer deltas are divided by the zoom factor.
- The wire's start point tweens over 280 ms on a category change (skipped with reduce motion). The dotted flow runs only twice after a change, not forever: an endless SVG animation over a blurred backdrop kept the compositor busy and, at 4x CPU, left stale frames in screenshots. The panels have no backdrop blur of their own for the same reason; only the backdrop blurs.
- Opens from `#fb-prefs-btn` (bound by id at load; if absent `<html data-prefs-button="missing">`), `fb:prefs-open` (detail: a category id or `{category}`), Cmd or Ctrl and comma (toggles), and `/prefs?cat=<id>`. Closing a route-opened Preferences goes back if the app navigated there, else replaces with `/`. Esc, a click on the backdrop, the close button or any in-app link closes it.
- Interface size and reduce motion are `<html data-ui-scale>` (90, 110, 125; absent is 100) and `<html data-motion="reduce">`, stored as `formbench-ui-scale` and `formbench-motion`. The module applies them at import, which is after first paint: `public/prepaint.js` should copy both keys to the attributes so a scaled window does not jump. That file is the theme owner's, so it is left for them.
- Theme swatches are read from the loaded stylesheets (`:root[data-theme="<id>"]`, falling back to `:root[data-mode="light"]` or `:root`), so they follow fb-themes.css with no second copy of the colours. The dot is the live accent.
- Data shows `parity.release.status`; Refresh is maintainer and above; `parity_checkout` goes through `settings.set`, which needs admin and the owner on a local engine, and the engine's refusal text is shown under the field. Stage shows the folders holding the app checkouts that `stage.apps` found: the engine does not report `FB_FAMILY_ROOT` itself, and it has no "keep apps running" setting, so that toggle is left out. Agents embeds the existing Access tokens panel and lists the tools allowed always for this engine run, read with the window key through `alwaysAllowed()`.

## Testing dashboard /dashboard/testing · _unreleased (src/modules/dashboards/testing.ts, testing.css, testing.charts.ts, testing.charts.css) {#dash-testing}

- Data: there is no command that lists results, so the page reads every session with `sessions.list` (pages of 100, at most 20 pages), then `sessions.get` for each (six at a time) and takes each row's `result`. Probe coverage reads `comparisons.get` for each app with a result (four at a time, cached per mount): probes listed are rows with a `probe` and no `retired_in`; a probe is covered when it has a result other than skip, on any release. It reloads 800 ms after the last `session` engine event.
- Via: a session in agent mode is "Agent"; a manual session whose environment notes are exactly "FormBench test stage" (what the stage writes in `ensureSession`) is "Stage"; any other is "/test".
- Days are local calendar days of a result's `updated_at` (the time its outcome was last set). Deltas compare the last 7 days with the 7 before and are hidden when the week before had none.
- Outcome colours: works, partial and broken read the `--fb-grade-*` tokens with FormBench's grade hues as fallbacks; missing has its own violet (`--fb-testing-missing`) so it never shares broken's red; skip reads the untested grade. The two outcome cards remap `--fb-series-1` to `-5` onto these inside the card only, so the shared chart calls colour by series order and still show outcome colours. Checked with the dataviz validator: CVD and normal-vision separation pass in both modes; in dark, green and amber sit slightly above the lightness band, so every chart also has a legend, tooltips and a hidden data table.
- `demoAnalytics()` stands in for `loadAnalytics()` until the analytics module merges; it fills app names and totals from `overview.get`. `testing.charts.ts` stands in for `src/ui/charts` with the contract's `stackedBars`, `donut`, `lines` and `bars` (plus `format` and `max` on bars, used for the percentage coverage bars); swap the import and delete the two `testing.charts.*` files when the chart library merges.
- Zero shift: every chart host has its final height at mount; skeletons and empty states are absolute overlays in the card; the results table keeps a pool of 12 rows patched in place under a reserved height of 13 rows.

## /dashboard/sources · _unreleased (src/modules/dashboards/sources.ts, sources-charts.ts, sources.css) {#dash-sources}

- Six KPI cards (sources, publishers, read in the last 30 days, median age, cells with their own source, cells resting only on row sources), a donut by kind, the twelve largest publishers, a histogram of source age with the 30-day line, sourced and unsourced cells per app, and a database-style table of every source with kind, comparison and age filters, sort, paging and CSV export.
- Ages count from the release date, not today, so the page reads the same for a given release on any day. The 30-day line comes from methodology 1.1 section 5, which is written for lanes; sources are measured against the same rule because a lane is only as fresh as what it was read from.
- A cell "has its own source" when its grade lists sources; otherwise it "rests only on row sources" when the row lists some; untested cells are left out because they need none.
- `demoAnalytics` builds the `Analytics` shape from `overview.get` and `comparisons.get`; swap it for `loadAnalytics` from src/engine/analytics.ts when that lands. The table, the histogram and the per-app chart read the comparisons directly because `Analytics.sources` holds only counts.
- sources-charts.ts is a stand-in for src/ui/charts with the shared call shapes (`bars`, `stackedBars`, `donut`, `histogram`). `histogram` takes two extras the shared one should carry: `max` (an overflow bin for everything past it) and `threshold` ({value, label}, drawn as a dashed line). Delete the file and import from src/ui/charts once those exist.
- The table pages by 50 and patches rows by key, so filtering never rebuilds the table. The header's Date range drives the same age filter as the table's age select; the two stay in step.

## Form theming: 26 themes and accent swapping · _unreleased (src/ui/themes.ts; src/styles/fb-tokens.css, fb-themes.css, main.css; public/prepaint.js; src/app/shell.ts setupTheme; src/styles/fb-shell.css theme icons; src/modules/testing/testing.css) {#form-themes}

## Board, rankings and the overview dashboard in the form.md way · _unreleased (src/ui/table.ts, table.css; src/modules/parity/board.ts, dashboard.ts, dashboard.css, viz/charts.ts, viz/viz.css; src/modules/testing/rankings.ts, rankings.css; src/modules/parity/index.ts) {#board-dashboard}

- The parity board moved from `/` to `/board` (view id `board`, nav `board`); `/` belongs to the home page. `?sort=&dir=` still work, and `?view=` and `?q=` are new.
- `src/ui/table.ts` is the shared database table: `dataTable({id, label, columns, key, sortKey, sortDir, external, onSort, rowAttrs, reserveRows, empty})` returns `{el, table, setRows, setSort, sortState, setFilter, setHidden, hiddenKeys, ordered, visible, onChange, columnPicker, sortMenu}`. Rows are keyed `<tr>` nodes that are moved, never rebuilt; filtering sets `hidden`; column hiding sets `hidden` on every cell of the column and persists in `formbench-cols-<id>`. With `external: true` a header click only calls `onSort` (the rankings fetch the order from the engine). Helpers: `toolButton`, `setButtonCount`, `popover`, `viewTabs`, `searchField`, `checkGroup`, `chip`, `setChip`, `sortRows`.
- The table scrolls inside its own box (78vh, sticky header inside it) when the box is narrower than the table's `min-inline-size`; when it fits it clips sideways and the header sticks to the stage. The test uses `offsetWidth`, which does not change with the scrollbar, so the class cannot flip back and forth.
- Category is the Form app's `wave` (six today). `data-cat` 1 to 8 maps a category to `--fb-series-N` with token fallbacks; a Form app with its own `[data-product]` hue keeps it on its tile.
- `/dashboard` uses `dashScaffold(root, 'overview', ...)` from the kit. Its data comes from `demoAnalytics()`, a local stand-in for `loadAnalytics()` (src/engine/analytics.ts) built from `overview.get` and `comparisons.get`: the overview draws the app-level charts at once, then comparisons are read six at a time and the rest fills in place every 700 ms. Each comparison takes about a second on the engine, so a single `Promise.all` left the page empty for most of a minute. Swap `demoAnalytics` for `loadAnalytics` once the analytics command is merged.
- The charts in `src/modules/parity/viz/charts.ts` follow the CHARTS agent's API (`sparkArea`, `bars`, `stackedBars`, `donut`, `histogram`, `dumbbell`, `legend`, each `(host, opts) => {update, destroy}`) so the lead can point the import at `src/ui/charts` at merge; they add optional `colour`, `keys`, `format`, `unit`, `max` and `label` fields.
 (src/ui/themes.ts; src/styles/fb-tokens.css, fb-themes.css, main.css; public/prepaint.js; src/app/shell.ts setupTheme; src/styles/fb-shell.css theme icons; src/modules/testing/testing.css) {#form-themes}

- The window carries the family's 26 themes (FormDirector's list, ids and labels). `<html data-theme>` is the theme id, `data-mode` is `dark` or `light`, `data-oled` marks FORM-DARK and AMOLED Black. Style light-only rules with `:root[data-mode="light"]`, never `[data-theme="light"]`, which now means the one theme called Light.
- FormBench's own palettes are two of the 26: its old dark is Studio Dark (`studio`), its old light is Light (`light`), both with their exact surfaces, washes and bars. A saved `dark` from before reads as `studio`. With nothing saved the window follows the system: Light when the system is light, FORM-DARK (the family default) otherwise, and it follows a system change live until a theme is chosen.
- fb-themes.css sets each theme's surfaces and inks (ground, pane, control, edge, edge-strong, ink, ink-soft, ink-faint) and any override. fb-tokens.css derives every other colour token per mode from those (inset, float, hover, press, grid, veil, shadows, the status colours, their washes, the bars), so every theme resolves every token. fb-themes.css must load after fb-tokens.css. Theme surface values follow FormDirector's; each ink-faint was raised toward ink-soft until it reads at 4.5:1 on ground and pane.
- Accent: `--fb-hue` is the app hue (#f07a2e) or the chosen accent, set inline. Dark themes show it as is; light themes show it at 68% toward black so text links reach 4.5:1. `--on-accent` is black or white by contrast against the shown accent, computed by prepaint.js and themes.ts. Default orange now carries black text (7.5:1; white was 2.8:1).
- Light status colours: partial is #7d5800 (was #b07a10, 3.4:1), full #1b6f45. Fjord's rival blue is lighter to read on its wash.
- New tokens for other areas: `--fb-accent-soft`, `--fb-accent-line`, `--fb-hover`, `--fb-glass`, `--fb-glass-edge`, `--fb-shadow-window`, `--fb-series-1` to `--fb-series-6` (chart series; 1 is the accent).
- prepaint.js sets theme, mode, oled, color-scheme, a `var(--ground, <hex>)` background and the accent before first paint. Keys: `formbench-theme`, `formbench-accent` (hex), `formbench-theme-dark` and `formbench-theme-light` (the toggle's way back).
- testing.css used `var(--bg, #111)` (an undefined token) for ink on accent and status fills, unreadable on light themes; it now uses `--on-accent` and `--on-ink`.

## The window shell in the FormPortal way · _unreleased (index.html; src/app/shell.ts setupNav, setupFold, setupSearch, setupApps; src/styles/fb-shell.css; src/ui/icons.ts home, stage, gear, side-fold) {#shell-portal}

- Layout: `#fb-menubar` (hidden while `:empty`, for the menubar agent), the slim `#fb-topbar` across the full width, `#fb-sidebar` on the left and `#fb-stage`, as one grid on `.shell`. The top bar's three columns are `1fr | search | 1fr`, so the route title changing on the left never moves the centred search; the title column is padded by the sidebar width so it lines up with the stage.
- The sidebar nav is static HTML with inline SVG so it paints with the page. Board points at `/board` with `data-nav="board"`, Home at `/` with `data-nav="home"`: the views that own those routes must set `nav` to those ids for the item to light up.
- The "Form apps" list is built from `overview.get` through the parity store's `loadOverview` (the same promise the board uses, so no second request) and kept current by `onOverview`. It is its own scroll area (`flex: 1 1 0`) between the nav and the foot, so rows arriving never move anything; the window test's zero layout shift on `/` still holds. Its classes are `fb-sideapp*` because `.fb-app` belongs to the app page.
- The bar per app is a `scaleX` of `--fb-app-p`, no width change. The current app (`/compare/<id>`) gets `aria-current` from the shell, since its links carry no `data-nav`.
- Collapse to a rail reuses `data-nav="folded"` and the `formbench-nav` key that `public/prepaint.js` already reads before first paint. The column only animates while `data-side-moving` is set, so a stored rail never animates in on load. Ctrl B (Cmd B on macOS) toggles it on wide windows.
- Ctrl K / Cmd K and `/` focus the search; the hint text is set in `mountShell`, before `data-fonts` makes `#app` visible. Under 900 px the sidebar is a drawer behind the menu button, closed by the scrim, Escape, a link or a route change, and search opens under the top bar.
- The footer moved into the sidebar foot (links and the licence line), as FormPortal's social row.

## Dashboard kit and the dashboard routes · _unreleased (src/ui/dashkit/index.ts, glyphs.ts, dashkit.css; src/modules/dashboards/index.ts, tabs.ts, flows.ts, history.ts, rivals.ts, sources.ts, testing.ts; src/engine/analytics-types.ts) {#dashkit}

- The page chrome follows the owner's form.md dashboards: a title, a view tab strip with icons and an ink underline on the active tab, a right toolbar (Filter, Date range, Search, More, a "+ New" split button), KPI cards, a card grid, sections with their own tab strip, legend chips, skeletons and an empty state. Written for FormBench; no form.md source was available.
- KPI cards have two layouts. Without a sparkline the number is centred (form.md's "Sum of" cards). With one, the label, number and delta sit on a grid (`label / value delta / caption / spark`) so a long delta wraps beside the number instead of covering it, and the area sparkline bleeds to the card's lower edge. `kpiCard` returns `update()` so pages patch the text and path in place; the sparkline space is reserved by `--fb-dash-spark-h` whether or not values have arrived.
- The kit draws its own tiny sparkline path rather than importing the chart library, so it works before `src/ui/charts/` merges; `kpiCard().spark` is the slot a page can hand to `sparkArea` instead.
- `--fb-dash-primary` reads `--fb-series-1` (purple, from the charts stylesheet) and falls back to `--accent`, so the "+ New" button and the sparklines are orange until the chart tokens land.
- The grid uses `auto-fill` with a track floor of `max(15rem, 1/cols of the row)`: exactly `cols` columns when there is room, fewer when not, one column at 640px and below. Spans of 3 and 4 become full width under 1080px and every span does under 760px, so a span never makes implicit columns.
- Phone layout: the bar turns into a column with `flex-wrap: nowrap`. With wrap on, a column flex line takes the widest item's max-content width, so the tab strip's full width pushed the toolbar and "+ New" off the screen. The tab strip scrolls sideways and a ResizeObserver scrolls the active tab into view once the strip has a width (it has none while its view is still hidden at mount).
- Filter and More render disabled until a page passes a handler or menu items, so no control looks live while doing nothing.
- Every `/dashboard/*` route registers with `nav: 'board'`, the sidebar key the shell highlights. The five page files are placeholders (header and skeletons through `placeholderPage`) that the page agents replace; each exports `mount(root): () => void`.

## The family menubar: macOS global, an in-window bar on Windows and Linux · _unreleased (src/modules/menubar/index.ts, commands.ts, model.ts, bar.ts, menubar.css) {#menubar}

- Where the menus live. The desktop shell's initialization script sets `window.__FORMBENCH_OS` (`macos`, `windows`, `linux`) and `html[data-desktop]` before the page's own scripts, so the strip's height is reserved by CSS before first paint (layout shift 0 at 4x throttle). macOS: the menus are the native global menu bar (`src-tauri/src/menu.rs`) and `#fb-menubar` stays empty. Windows and Linux: `#fb-menubar` holds an in-window bar. The web build has no `__FORMBENCH_OS`, so no menubar; the Preferences gear stays. The module sets `data-os` only if the shell has not.
- No Tauri IPC reaches the window: the main window is a loopback page and `capabilities/default.json` grants it nothing, which stays so. A native menu item therefore reaches the window as a DOM event, `fb:menu` with the command id as `detail`, dispatched by the shell through `eval` from a fixed list of ids. The window runs it through `runCommand`, the same code the in-window bar runs.
- Commands (`commands.ts`): Preferences dispatches `fb:prefs-open` (About asks for `{ panel: 'about' }`, Choose Theme for `{ panel: 'appearance' }`); routes go through `navigate`; Toggle Sidebar clicks the shell's `#fb-side-fold`, so the shell's own fold code and its ARIA state run. Themes come from `src/ui/themes.ts`: Next and Previous step through `THEMES`, Light or Dark is the shell's `toggleTheme`. Refresh Release runs `parity.release.refresh` (maintainers) and hands the result to `noteRelease`; Propose Change opens Maintain on the open app (`?maintain=1`, admins) or sends the person to Compare to pick one. External links use `window.open`, as the rest of the window does.
- Windows type: a flat bar, Alt mnemonics (underlined while Alt is held or the bar has the keyboard), Ctrl accelerators shown as `Ctrl+Shift+R`, Preferences in File, Redo `Ctrl+Y`. Linux type: GNOME-like, rounder and roomier popovers, accelerators shown GTK's way (`Shift+Ctrl+R`), Preferences at the end of Edit, Redo `Shift+Ctrl+Z`, and F10 opens the first menu as GTK does (on Windows F10 focuses the bar). FormDirector draws one bar for every platform; the two types follow each platform's own convention.
- Keyboard: Alt tapped alone or F10 takes the bar; Alt+letter opens that menu; arrows, Home and End move; Left and Right walk menus; Enter or Space runs; a letter runs the item with that mnemonic; Escape steps back and returns focus to where it was. ARIA: `menubar` with one tab stop (roving tabindex), `menuitem` buttons with `aria-haspopup`, `aria-expanded` and `aria-controls`, `menu` lists labelled by their button, `separator`s, `aria-keyshortcuts`. Menus are built once into `#fb-overlay-root` at `--z-dropdown` and only shown, hidden and placed after that.
- Keys the bar does not take: the editing keys (the webview does those), and Ctrl B for the sidebar, which the shell owns; the menu still shows them.

## Vite 8.4.4, and the window test's clash comes from a newer release · _unreleased (package.json, package-lock.json; tests/window/test_window.py clashing_engine) {#vite-844}

- `npm audit` in CI failed on GHSA-p4f5-76q4-ffq7 (Vite 8.3.0 to 8.3.6, network-exposed dev server). Vite is pinned to 8.4.4, the fixed release; `npm audit` reports 0 findings. The window never exposed the dev server (`server.host: false`), but the family rule is zero findings. Both builds pass on 8.4.4.
- `test_data_updates_ask_about_a_field_changed_on_both_sides` made its clash by editing the shipped tracker files (`registry.json`, `parity/formvis.json`). The engine no longer loads the tracker at start, so no data update was raised and the card never appeared. The fixture now ships a newer formai-parity release beside the bundled one (version 9999.12.31, formvis.r001's feature changed, its `.sha256` written), which is the path real updates take. The test's checks are unchanged.

## Products are release records; the header search reads the Form app's lane · _unreleased (src/engine/types.ts ProductDTO, ProductSummaryDTO, SearchDTO; src/engine/catalog.ts formApps, productVersion; src/ui/fields.ts productSelect; src/modules/testing/test.ts; src/app/shell.ts; src/engine/client.ts, session.ts, src/modules/accounts/signin.ts) {#products-release}

- `products.list` answers the release's product records (Form apps first, rivals and references too) with `has_comparison`, plus `hue`, `group`, `status` and `sort` for Form apps. `ProductDTO` now has that shape: `kind`, `vendor`, `licence`, `homepage`, `repository`, `lane`, `family`, `latest`, `verified`, and optionally `tested` and `release` when the engine adds them. The old engine product shape (`alt_of`, `official`, `best_rival`) lives on as `ProductSummaryDTO` for what still returns it (rankings, row detail, search).
- `productVersion(p)` is the version to test: `tested.version`, else `release.version`, else a Form app's `family.released`, else a product's `latest.version`. The /test cards show it ("No release yet" only when none of these exist) and the Start dialog fills its release field with it. A card's official score comes from `rankings.get` (the product record has none); a null percentage reads "untested".
- `productSelect` lists only `kind: "form"` under Form apps; the /test grid shows only Form apps with a comparison.
- Header search: products show their name and the Form app's parity, or "untested" when the percentage is null (it used to print "null%"); the `alt_of` suffix is gone. A capability shows the grade of the comparison's own Form app lane (`grades[product]`); rows are keyed by product id, so the old `grades.m` was always empty.
- The window's own sign-in event is `fb:auth-required` (was `fr:auth-required`); dispatch and listener changed together and nothing outside the window uses it.

## Maintain sends only what formai-parity accepts · _unreleased (src/modules/parity/maintain.ts editCell, addSource) {#maintain-valid}

- formai-parity's `tools/validate.py` rejects a grade other than untested with no source. The grade dialog now refuses Add to proposal until such a grade names at least one source id, and refuses ids that are neither in the comparison nor added as a source in the same draft (the ids the dialog's datalist offers). Untested may go without.
- Add a source offers exactly `validate.py` `SOURCE_KINDS`: vendor-docs, release-notes, source-code, readme, changelog, repository, official-site, review, press, listing, unknown. `test-run` and `other` were never valid there.

## Browse follows the release and row events, deep links open their row · _unreleased (src/modules/parity/store.ts, apppage.ts, comparemode.ts, release.ts, browse.css) {#browse-fixes}

- `*` means every comparison. `comparisonChanged('*')`, a `comparison` event with product `*` and a `release` event (with `version`) all go through `dropAll`: the comparison cache is cleared, every `onComparison` listener hears `ALL` once (debounced 120 ms, so the `comparison` and `release` events of one refresh cost one refetch), and the board's overview is refetched. The app page and Compare answer `ALL` by refetching only the page that is open and patching it by key; other cached pages refetch when they are next entered, showing their old data until then. The window works when no `release` event ever arrives: `*` alone does it.
- The overview refetch goes through `applyRelease`, the same path as `releaseLoaded`, so a version change seen only in the overview (a refresh made from MCP or another window) also drops the cache. A `release` event sets the known version first, so the overview that follows does not drop everything a second time.
- The engine sends `row.updated` with `row` (the id) and no product. The product is the text before the first dot of the row id (`formlit.r041` is `formlit`). The old `row` event (`id`, `product`, from verification) is still heard.
- The release badge's Refresh carries `data-min-role="maintainer"` (the command needs a maintainer); the shell's role CSS hides it from the first paint. The badge's cached status follows every release notice, and the "loaded vX" toast compares with the version shown when Refresh was pressed.
- `/compare/<app>?row=<id>` (header search, rankings, reports) opens that row and scrolls it to the top of the stage. The row's detail is built synchronously before `open` is set, in the same task that lifts `data-fb-await`, so the first visible frame already has it open; when the data was already in hand the reveal waits a microtask so the router's scroll reset runs first. `.fb-row` has `scroll-margin-block-start` so the sticky lane head does not cover it. The wanted row is forgotten once handled, so later refreshes do not scroll.
- Compare recounts each chosen lane over the shared scored rows of the parity section only; reference rows are graded but never counted, as on the app page.
- Checked against a mock engine under 4x CPU and a slow network: a cold `?row=` load (row open, in view, layout shift 0), a `*` plus `release` event pair (the open page refetched and a renamed row patched in the same node, layout shift 0), and a `row.updated` event (one refetch).

## The FormRanker names become FormBench names · _unreleased (index.html; src/styles/fb-tokens.css, fb-shell.css, fb-ui.css, main.css; every module stylesheet that read a token; src/app/shell.ts, router.ts; src/ui/overlay.ts, fields.ts; vite.config.ts) {#fb-names}

- Every `fr-` class, id and custom property in the window is now `fb-`: the tokens (`--fb-full`, `--fb-part`, `--fb-none`, `--fb-rival`, `--fb-gold`, `--fb-bar`, `--fb-bar-part`, the washes and `--fb-track`), the shell ids (`#fb-stage`, `#fb-title`, `#fb-side`, `#fb-search`, `#fb-theme`, the slots), the overlay roots `#fb-overlay-root` and `#fb-toast-root` (the stacking law and `overlay.ts` render into them), the warm empty states (`.fb-warm`) and generated field ids. The three shell stylesheets were renamed with them (`git mv`, then the imports in `main.css`). Each site was a separate hand edit.
- Left on purpose: the `fr-owner` meta and the `<!--fr:meta-->` marker are written by the engine (`backend/app/core/spa.py`, checked by `backend/tests/test_modes.py`), and the `fr:auth-required` window event is internal; renaming them needs the engine in the same change. The `FR_` engine variables in `tests/window/test_window.py` are the engine's own names, which the engine reads as a fallback for one release.
- The web build's base is `/bench/` (was `/ranker/`) and the Vite proxy follows it. `FB_WINDOW_BASE` and `FB_WINDOW_OUT` set the base and output folder; the old `FR_WINDOW_BASE` and `FR_WINDOW_OUT` are still read when the new ones are unset, so `build_app` keeps working until it moves to the new names. Everything else that builds a URL already goes through `import.meta.env.BASE_URL` (`src/app/base.ts`).
- The nav item that opens `/compare` reads Compare: it opens Compare mode now, and an app's own page is reached from the board.

## Browse mode on the formai-parity release · _unreleased (src/modules/parity/store.ts, board.ts, apppage.ts, comparemode.ts, release.ts, maintain.ts, browse.css; src/engine/types.ts ComparisonDTO, OverviewDTO and the Parity types) {#browse}

- The parity data is no longer the Parity Tracker's: the engine imports a formai-parity release (`format: formai-parity-release`) and answers `overview.get`, `comparisons.get`, `parity.release.status`, `parity.release.refresh` and `parity.propose` in the shapes of the phase 2 contracts (section 3). `ComparisonDTO` and `OverviewDTO` in `types.ts` now carry those shapes; the old tracker views (`overview.ts`, `compare.ts`, `bits.ts`, `data.ts`, `parity.css`) were removed, since nothing they read (groups, hues, `best_rival`, `refs`, lane objects with a key and kind) exists in a release. The moderation tabs (grade proposals, data updates) and About stay; their shared helpers moved to `store.ts` and their styles to `browse.css`.
- Board (`/`, `board.ts`): one table row per Form app from `overview.get`: parity with a bar, rank among counted rivals ("2 of 5"), reference score, beyond count, untested count, freshness ("Stale, 41 days ago" when over 30 days or undated) and status. Column headers sort in place: the rows are keyed by product and `keyed()` only moves them, so focus, hover and scroll survive. The sort is kept in `?sort=&dir=`. The table wrapper reserves the height of the last known row count (`formbench-board-rows` in localStorage, 47 the first time) plus the header before data arrives; widths are fixed (`table-layout: fixed`) and numbers are `tabular-nums`, so filling moves nothing.
- App page (`/compare/:product`, `apppage.ts`): a persistent head (status and data version, "X vs baseline" or "X among its rivals", the headline with three lines reserved, the rivals-only note, the baseline and its note, the release badge, Compare lanes and Maintain), lane cards (role, parity with its tally, rank, reference, beyond, tested version and freshness), then one body per product kept in a Map and shown or hidden, never rebuilt. Each body has the sections Parity, Reference, Beyond, rows grouped by category; a row is a `<details>` whose summary is the feature, the baseline note, flags (Gap, Not scored, Probe) and one grade chip per lane on a shared CSS grid (`--fb-lanes`). The detail (every lane's grade, evidence, sources linked with publisher and read date, verified mark, tested version and freshness; the gap with reason, plan, target version and tracking; the probe; row sources; history; the row panels other modules contribute) is built the first time the row opens and patched in place afterwards. A new release or a row event refetches the comparison and patches rows, chips and lane cards by key.
- Compare (`/compare`, `comparemode.ts`): choose a Form app, then two or more of its lanes as chips; only rows every chosen lane has a grade for are shown, and each lane's score is recounted over the shared scored rows. Every row carries a chip for every lane; choosing lanes only hides or shows chips and rows. "Only rows where the grades differ" narrows further. State lives in `?app=&lanes=`.
- Release badge (`release.ts`): version, source (bundled, cache, download), a title with the release date, methodology and counts, and Refresh (`parity.release.refresh`). A refresh that loaded a new version drops every cached comparison and refetches the board and open pages in place; one that kept the old data shows the engine's `error` in a toast. The badge reserves its width (version and source have minimum widths), so its text arriving moves nothing.
- Maintain mode (`maintain.ts`): the Maintain button carries `data-min-role="admin"`, so the shell's role CSS hides it for anyone else from the first paint, and `canMaintain()` checks the role again. When on, the page gets `data-fb-maintain` and the Edit, Gap and Probe buttons appear in opened rows; each edit goes into a per-product draft (one change per row and lane, the latest wins), pending grades are outlined in the chips, and the tray lists the changes with a summary and Send proposal. Send calls `parity.propose {comparison, summary, changes}` with changes in formai-parity's proposal ops (`grade` with `to`, `evidence`, `sources`; `gap`; `probe`; `source`) and shows the returned path, branch and `next` command with a Copy button. The window never pushes or opens a pull request; `formpr` in the checkout does that.
- First paint of an app page: the head's text (headline, baseline note, the rivals-only note) has no fixed length, so reserving its height cannot be exact. Until the current product's comparison is in hand the page carries `data-fb-await`, which makes every child `visibility: hidden` except the loading line and the failure line; the data fills the hidden nodes and the attribute goes in the same task, so the first visible frame is the final layout. `.fb-app` is the positioning parent of the loading line (the stage is `position: static`), so the line sits at the top of the page and the hidden head growing cannot move it. A product already loaded shows at once.
- `verified` on a grade is a methodology level (research, owner-tested, community-verified), not a boolean. Research is the default and shows nothing; the other two show a badge with their name.
- The release badge asks `parity.release.status` itself when nothing has reported a release yet (an app page opened directly); one request is shared by every badge.
- Verified against a mocked engine (stdlib server in the session's scratch folder answering the section 3 shapes from the 2026.12.18 release file) in Chromium at 4x CPU, 150 ms latency and 1.6 Mbps: board cold load, a sort by name (the same row nodes kept), a click from the board to an app, cold loads of a baselined app, a rivals-only app and Compare, About; layout shift 0 on each and no console, page or HTTP errors. The window smoke in `tests/window` was not run (the engine needs FastAPI and the new commands).

## The outside agent question · _v0.10.2 (src/app/agent-consent.ts startAgentConsent; src/main.ts boot) {#agent-consent}

- The window takes its key from the desktop shell (`window.__FORMBENCH_WINDOW_KEY`, read once and deleted) or claims it with the launcher's code from `#claim=<code>` in its address (removed from the address bar at once, the code works once, so the key is kept in sessionStorage for a reload of the same tab). Without either it never polls. It then polls `GET /api/agent/consent` every second with it. Each waiting request opens the shared dialog with what the agent asked for and its arguments, one line each; Deny, Allow once and Always allow this tool answer it (the last only when the engine offers it, never for `run_command`), and closing the dialog any other way denies. A request the engine withdrew (answered elsewhere, timed out) closes its dialog. Every call uses the build's base path (`BASE`), so the development window under `/ranker/` reaches the engine through the Vite proxy.

## Settings > About and the third-party notices · _v0.10.2 (src/modules/system/about.ts aboutPanel, noticesSection; system.css .sys-about, .sys-notices; src/app/core-views.ts settings lede) {#notices}

- Settings has an About tab (order 90, last): one line on the licence and a closed `<details>` "Third-party notices". Its text is fetched from `/api/notices` the first time the section opens, not with the tab, because it is about 1 MB. The box has a fixed 20rem height from the start and scrolls inside itself, so the text arriving moves nothing; a failed fetch says so in the same box and is retried on the next opening. The tab is not opened on first paint, so the header and the overview are unchanged.

## Moderation, Data updates · _v0.10.2 (src/modules/parity/updates.ts registerUpdates; src/engine/types.ts UpdateQuestionDTO; src/app/core-views.ts the mod lede; tests/window/test_window.py test_data_updates_ask_about_a_field_changed_on_both_sides) {#data-updates}

- The questions the engine opens when new parity data and a local edit changed the same field (`updates.list`, backend HASHOUT `#data-merge`), one card each in the proposals' card style: the feature, product and field, `Yours:`, `Shipped:`, the data revision and row id, and **Keep mine** and **Take shipped**. For the field `row` (an edited row the new data dropped) the two lines read as keeping or removing the row.
- Same layout rules as the proposals tab: the section reserves 12rem, the list patches keyed cards in place, and the empty line starts hidden so it does not flash before the first answer; it reloads on any row change, which a decision also sends.
- The window test builds the clash for real: it boots the engine on a copy of `data/`, edits `formvis.r001` through `./formbench cli`, gives the copy a new revision with a different feature for that row, boots again so the start-up load merges, then opens `/mod?tab=data-updates` at 4x CPU, checks both values, takes shipped and sees the empty line. Layout shift must be 0.

## The window smoke (F7) · _v0.9.6 (frontend/tests/window/test_window.py) {#window-smoke}

- FAMILY_TEST_PLAN v0.3.2 F7: the desktop window (`FR_WINDOW_BASE=/ FR_WINDOW_OUT=dist-desktop npm run build`) served by the engine (`FR_ENV=desktop`, `FR_BASE_PATH=/`, `FR_STATIC_DIR` the build, an empty data folder and home) is opened in Chromium at 4x CPU slowdown, 150 ms and 1.6 Mbps, with the owner signed in by the page itself. Passes only with a title, no request refused (403), none failed or 4xx or 5xx, no console or page error, and layout shift exactly 0 after load, network idle and a 3 s settle. One page, `/` (the window has one HTML document). No request is ignored. Found two shifts, both fixed (FB-171, FB-172, below). Not opened by it: the comparison page, whose own `waitIndicator` sits in flow inside `.pv-matrix-host` and may move the same way (unchecked, not changed).

## The overview's loading line no longer moves the page · _v0.9.6 (src/modules/parity/parity.css .pv-ov-stage > .pv-wait, pv-slide) {#overview-wait}

- Found by the window smoke (F7, ledger FB-171): under 4x CPU and a slow network the delayed loading line (`waitIndicator`, shown after a short delay while the overview loads) was an in-flow row above `.pv-ov-body`, so the body moved down 40 px when the line appeared and back up when it left, two shifts of 0.0074 on every cold load (the 0.0149 the v0.9.4 and v0.9.5 notes recorded and left alone). It is now positioned over the top of the stage (`position: absolute` in `.pv-ov-stage`, which is `position: relative`), above the hidden body that already reserves the height, so it takes no room. Its bar slid with `inset-inline-start`, which the browser counts as a layout shift of about 1e-7 per frame; `pv-slide` now moves it with `transform`. The comparison page's `waitIndicator` inside `.pv-matrix-host` was not changed (F7 does not open it).

## First paint knows the local owner is signed in · _v0.9.6 (public/prepaint.js; backend app/core/spa.py _tags) {#owner-first-paint}

- Found by the window smoke (F7, ledger FB-172): with an empty `localStorage` (a first launch, or a new data folder) `prepaint.js` marked the page signed out, so the top bar painted "Sign in" and "Join free" and then, once `account.me` answered, swapped them for the two 36 px account slots, moving the theme button 80 px to the right (0.0001 of the viewport, but a shift). The engine signs its local owner in on every page it serves, so it now says so in the page: `spa.serve` adds `<meta name="fr-owner" content="admin">` in local mode only, and `prepaint.js` reads it when there is no stored session and sets `data-signed-in` and the role, exactly as a stored session does. A production page has no such meta and starts signed out as before. The dev server does not add it (unchanged).

## Family tools · _v0.9.0 (src/engine/types.ts RankerGroup, src/modules/parity/data.ts pendingLabel)

The registry from tracker v5.16 has a fourth group, `tools` (Family tools: FormCompiler, FormBench, FormTray, formMCP, formskills). A family tool with no comparison reads "Not compared for parity", as in the tracker, instead of "Built, comparison pending".

## The header fits an admin's nav · _v0.8.0 (src/styles/fr-shell.css .nav-item, .search, the two compact-header media queries)

The local owner is an admin, so the nav carries eight items (Moderation and Admin with the six everyone sees), and at 1280 to 1440 px they ran 86 px under the search box. Nav items now pad with `--sp-2`, the resting search box is 9.5rem (it still grows to 16rem on focus), and the compact header with the menu button starts at 1180 px instead of 900 px. Measured with the owner signed in at 1440, 1366 and 1280 px (10 px clear of the search box) and at 1180, 1100, 1000 and 901 px (compact header).

## No sign out on a local owner · _v0.8.0 (src/modules/accounts/menu.ts, src/engine/types.ts PublicConfig.local)

When `/api/config` says `local`, the account menu hides Sign out and the separator above it: the engine signs the owner in again on the next page, so the button would do nothing visible. The menu is a closed popover when the config arrives, so hiding the two nodes moves nothing on screen.

## The desktop build of the window · _v0.7.0 (vite.config.ts base and outDir)

`FR_WINDOW_BASE` sets Vite's `base` and `FR_WINDOW_OUT` its `outDir`; both default to the web build's `/ranker/` and `dist`. `build_app` builds with `/` into `dist-desktop`, which the desktop app carries as its `window/` resource and its engine serves at the root of a loopback port. Everything that builds URLs already goes through `import.meta.env.BASE_URL` (`src/app/base.ts`, the event socket in `src/engine/client.ts`), so nothing else changes. The web build in `dist` is left alone, so `./formbench serve` keeps working under `/ranker`.

---

## The brand credit · _v0.6.4 (index.html .brand, styles/fr-shell.css .brand-eyebrow, .brand:has(.brand-eyebrow))

The owner's credit for every form* app is "by nodemode.ai", lowercase, so the top bar's eyebrow reads that instead of "by FormAI" (its aria-label too), with `translate="no"` and `text-transform: none` (the shared eyebrow rule upper-cases everything else). Inline beside the name it is 14 characters where "BY FORMAI" was 9, and at 1440 px it pushed the nav under the search box ("Reports" cut); measured in Chromium under 4x CPU and a slow network. So the brand stacks the credit under the name (`.brand:has(.brand-eyebrow)`: column, start-aligned, `--sp-1` gap) inside the 60 px bar, which leaves the nav more room than before. Measured at 1440, 1200, 1000, 820 and 390 px against the unchanged build: no top-bar or page overflow added (390 px overflows by 57 px in both), and the layout shift at 820 px (0.094, the sign-in page's own) is the same in both.

## Org-navi-map

```
frontend/
├── index.html                  static shell (nav, top bar, slots, overlay roots), meta marker
├── package.json                vite 8.4.4, typescript 7.0.2, markdown-it 15.0.2, all pinned
├── tsconfig.json               strict, bundler resolution, JSON modules
├── vite.config.ts              127.0.0.1:5280, host false, proxy to the engine on 8280
├── oc_install(.bat)            npm install
├── boot_frontend(.bat)         npm run dev
├── public/
│   ├── prepaint.js             theme, role and signed-in state before first paint
│   ├── favicon.svg             ranking mark
│   └── fonts/                  Inter 4 variable (OFL 1.1) and its licence
└── src/
    ├── main.ts                 boot: shell, session, router, events, modules by glob
    ├── version.ts              VERSION constant
    ├── app/
    │   ├── registry.ts         views, shared components, panel contributions
    │   ├── router.ts           history routing, one persistent section per view
    │   ├── shell.ts            theme toggle, mobile nav, search, slots
    │   └── core-views.ts       /admin, /mod, /settings tab shells
    ├── engine/
    │   ├── client.ts           cmd(), EngineError, live event stream
    │   ├── session.ts          signed-in account, role mirror on <html>
    │   ├── catalog.ts          cached products.list
    │   └── types.ts            every DTO the engine returns
    ├── ui/
    │   ├── dom.ts              h(), keyed lists, patch helpers, delayed indicators
    │   ├── icons.ts            family icons.json plus FormBench icons, currentColor SVG
    │   ├── overlay.ts          dialogs, popovers, toasts in the overlay roots
    │   ├── badges.ts           grade, observed and status pills, chips, avatars
    │   ├── fields.ts           form controls, product picker, segmented control
    │   ├── format.ts           relative times, numbers, percentages
    │   └── markdown.ts         markdown-it with raw HTML off
    ├── styles/
    │   ├── main.css            imports in order
    │   ├── fr-tokens.css       grade colours, layout sizes, hues for new products
    │   ├── base.css            Inter faces, reset, hidden scrollbars
    │   ├── fr-shell.css        side nav, top bar, slots, mobile drawer
    │   └── fr-ui.css           shared component classes
    └── modules/
        └── system/index.ts     admin panel: site rules
```

---

## Table of contents

- [index.html](#index-html)
- [public/prepaint.js](#public-prepaint)
- [src/app/router.ts](#src-app-router)
- [src/app/registry.ts](#src-app-registry)
- [src/styles/fr-shell.css](#src-styles-fr-shell)

---

## index.html {#index-html}

### index.html · static shell
- refers-to: index.html :: body
- kind: rationale
- logged: v0.1.0 · 2026-10-12

The navigation, top bar and slot boxes are static markup so the chrome paints complete before any script runs. Role-gated links and the sign-in versus account boxes are switched by CSS on `html[data-role]` and `html[data-signed-in]`, which `prepaint.js` sets from the last session, so nothing appears or shifts after load.

## public/prepaint.js {#public-prepaint}

### public/prepaint.js · cached identity
- refers-to: public/prepaint.js :: formbench-who
- kind: explainer
- logged: v0.1.0 · 2026-10-12

`formbench-who` holds `handle:role` from the last `account.me`. It only decides which chrome to paint first; the engine stays the authority, and `session.ts` corrects the attributes if the cookie expired.

## src/app/router.ts {#src-app-router}

### src/app/router.ts · persistent sections
- refers-to: src/app/router.ts :: rootFor, activate
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Each view mounts once into its own section and is hidden, never destroyed, when another view is active. Returning to a view keeps its scroll, filters and typed input, and nothing is rebuilt. Routes are ordered by static segments so `/reports/new` beats `/reports/:id`.

### src/main.ts · sign in first (0.6.3)
- refers-to: src/main.ts :: boot; src/modules/accounts/signin.ts :: openSignIn
- kind: rationale
- logged: v0.6.3 · 2026-10-23

FormBench is internal, so boot waits for `account.me` and `/api/config` before starting the router. A signed-out visitor is moved to `/signin?next=<where they were going>` with `replaceState` before any view mounts, so no view mounts empty and has to be rebuilt after sign-in; signing in then navigates to `next`, which mounts that view for the first time with the session in place. With `open_read` on, boot starts the router as before. `openSignIn` compares the path without the base path, so the dialog no longer opens over the `/signin` page when FormBench is served under `/ranker`.

## src/app/registry.ts {#src-app-registry}

### src/app/registry.ts · provide and render
- refers-to: src/app/registry.ts :: provide, render, contribute
- kind: rationale
- logged: v0.1.0 · 2026-10-12

Modules never import each other. A shared widget (comments, votes, follow, ticket) is provided by its owner and rendered by name; when the owner is absent the slot renders as a hidden placeholder, so a module can be removed without breaking the build.

## src/styles/fr-shell.css {#src-styles-fr-shell}

### src/styles/fr-shell.css · toggles hidden on desktop
- refers-to: src/styles/fr-shell.css :: .icon-btn.nav-toggle
- kind: warning-context
- logged: v0.1.0 · 2026-10-12

The selector carries `.icon-btn` on purpose: `.icon-btn` sets `display: inline-grid` later in the file, and a bare `.nav-toggle` rule lost to it, showing the phone-only buttons on desktop.

## /dashboard/history: grade changes, sources read and lanes tested over time · _unreleased (src/modules/dashboards/history.ts, history.css; src/ui/charts/ stand-in) {#dash-history}

- The page follows form.md's "GitHub by day": six KPI cards (grade changes in the release, upgrades, downgrades, cells newly graded, sources read, lanes tested) with a delta against the bucket before and a sparkline, a stacked up and down bar chart, dense bars for sources read and lanes tested, a top-12 horizontal bar of changes per app, and a "Recent changes" table. The Day, Week and Month tabs of the Activity section re-bucket every series; the header's date range (All time, Past 90 days, Past 30 days) and search scope everything below them. `?view=week|month` and `?range=90d|30d` are kept in the URL.
- Kinds: a change from untested to a grade is "newly graded"; a graded cell moving to a better grade is an upgrade; anything else (worse, or back to untested) is a downgrade. The stacked chart's "moved up" is any move to a higher rank (untested 0, none 1, partial 2, full 3), so newly graded cells count there as up, which matches `Analytics.series.grade_changes[].up`.
- Data: `demoAnalytics()` builds the `Analytics` shape on the client from `overview.get` and `comparisons.get` per app (series only; the other parts are empty) until `loadAnalytics` is merged; the table always reads row history from `comparisons.get`. Each comparison call rebuilds the engine snapshot (about 1 s on a loaded machine, serial), so the page paints as comparisons arrive (debounced 300 ms) with the count line reading "Reading n of N apps", and the charts are held at reduced opacity until the last one lands. When `analytics.get` lands, swap `analyticsFrom` for `loadAnalytics` and keep the table on comparisons.
- All series dates in the bundled 2026.12.19 release: every row history entry is dated 2026-12-18, sources were read between 2026-10-07 and 2026-12-18, lanes were tested on 2026-12-18. So the Day view shows one tall bar for grade changes and the KPI deltas read "-100% vs the day before" on the release day, as form.md's do on a quiet day.
- About 20 sources carry a date read years before the tracker existed (the oldest is November 2017; most look like publication dates). Left alone, All time in the Day view would draw 3,300 empty bars, so each view keeps its newest 120 days, 104 weeks or 240 months and the stamp says "the last n days; Month covers all time". KPI sums follow the buckets shown, so they always agree with the charts under them.
- Colours: moved up is `--fb-series-1` (the theme accent) and moved down `--fb-series-2`, both from the theme. Purple and coral were run through the dataviz palette validator on the Studio Dark pane (CVD delta E 23) before the themes took the series tokens over.
- src/ui/charts/ in this branch is a stand-in written against the DATAVIZ chart contract (`sparkArea`, `bars`, `stackedBars`, `legend`) so the page builds; the CHARTS agent's library replaces it on merge. It reads series colours as `var(--fb-series-N, var(--accent))` and sets none on `:root`.

## public/favicon.svg {#public-favicon}

### public/favicon.svg · the ranking mark as a podium of Form apps
- refers-to: public/favicon.svg; ../assets/formbench_icon.png, formbench_icon_macos.png; ../assets/icon_src/
- kind: rationale
- logged: v0.6.1 · 2026-10-20

The three flat bars become a ranking in the redrawn Form family construction, at the owner's direction: three rounded capsule bars rising like a chart, with one family gradient (blue, violet, pink, amber) travelling diagonally across the group, bounded to the capsules so the whole spectrum runs from the left capsule to the right, the family's extruded edge, a faint, heavily blurred highlight on each and light numerals 1, 2 and 3, and real Form app icons standing on them: formvis first on the tallest centre bar, format second on the left and form.md third on the right, with a warm spotlight behind the winner. Earlier drafts (podium steps with faked top faces, flat glass steps, CSS 3D blocks, and capsules each with their own vertical spectrum and a hard highlight) were rejected as off in perspective, too flat, or too hard-edged; the capsules keep every edge round. All three icons go through one antialiased squircle mask so their edges match; form.md's edge pixels were cleared first, because its source carried a light fringe from the page it was cut from. Family tile with bloom, rim and drop shadow; the group is centred from a measured render. FormBench has no desktop build, so the favicon is the only shipped icon; because the mark contains the other apps' raster icons it wraps a 192 px PNG of the render, and assets/ keeps 1024 px full-bleed and macOS (824 px tile, 100 px margin) PNGs for a future desktop build. The ranking order and the three source icons live in assets/icon_src/ranker.py (RANK) and assets/icon_src/sources/; formvis was upscaled 4x from the FormAI launcher's 256 px copy.

### package.json · markdown-it 15.0.3, zero npm audit findings
- refers-to: package.json :: `dependencies.markdown-it`; package-lock.json (written by `npm install`, not by hand); src/ui/markdown.ts :: markdownHTML
- kind: rationale + gotcha
- logged: v0.9.3 · 2026-10-25

Family rule from `FAMILY_DEV_PLAN.md` v0.4.x Phase 2b (formai_dev sidecar): every frontend installs with zero `npm audit` findings. The one finding here was markdown-it 15.0.2, in the shipped bundle through `src/ui/markdown.ts`, which parses inline HTML and multi-line link reference definitions in quadratic time; 15.0.3 fixes it (ledger FB-002). Vite 8.3.4 was already past the launch-editor advisories. Checked against the engine (`FR_LOCAL`) in Chromium 1440 by 900 at 4x CPU, 150 ms latency and about 1.6 Mbps, hard reload: `markdownHTML` renders a heading, emphasis, escaped inline HTML, a reference link with `nofollow`, a fenced block and a list as before, a 20000-tag input in 125 ms. Layout shift was 0 in three of four runs; the first run after `npm install` moved `footer.site-foot` once (0.0495), most likely the first load after Vite re-bundled the new dependency, and it did not repeat. Found while checking, not changed here (ledger FB-016): `/api/config` and the auth calls are root-relative (`/api/...`) while the web build lives under `/ranker/` and the dev proxy only forwards `/ranker/api`, so under `./formbench` web dev the config request answers 404 twice per load; the desktop build (`FR_WINDOW_BASE=/`) is not affected.

## src/ui/charts/sankey.ts and src/modules/dashboards/flows.ts {#dashboards-flows}

### sankey.ts · hand-built Sankey, columns fixed by the full flow set
- refers-to: src/ui/charts/sankey.ts :: sankey, seriesColour; sankey.css; src/modules/dashboards/flows.ts :: mount, demoAnalytics, comparisonFlows, bestRival
- kind: rationale + gotcha
- logged: dv-flows · 2026-12-19

`sankey(host, {flows, height, top})` follows the chart contract in DATAVIZ.md and adds optional `label`, `colour`, `rank`, `unit`, `empty`, `toolbar` and `onTop`, and returns `controls` so a page can hide the Top and zoom groups while another tab shows. `top` defaults to 50 and 0 means All. Columns come from the longest path over every flow, not only the shown ones: with Top 50 the family view keeps only the large grade-to-grade ribbons, and computing depth from those alone dropped "Form app partial" into the category column. Ribbons are filled band paths (not stroked curves) so each can carry a source-to-target linearGradient in user space; stop colours are written as `style="stop-color: var(...)"` so themes recolour without a rebuild. Nodes, links and gradients are reconciled by key, so Top N, zoom and resize patch in place. A column's slot is at least one label tall, so tiny categories stay readable and the content grows taller than the viewport; Fit then scales it down. Plain wheel scrolls the page; Ctrl or Cmd with wheel zooms at the pointer; drag pans; + - 0 and arrows work when the viewport has focus.

Flows follow the contract: category name to `form:<grade>` for each parity row (retired rows skipped), then `form:<grade>` to `rival:<grade>` for the rival lane with the highest parity on that comparison. Comparisons whose lanes lack the Form app give no flows. `demoAnalytics` is the stand-in until `loadAnalytics` merges; it loads comparisons four at a time, because 47 parallel `comparisons.get` calls from one page stalled after 7 answers on a local engine and never finished.

## src/modules/dashboards/rivals.ts {#dashboards-rivals}

### src/modules/dashboards/rivals.ts · the Rivals dashboard and its stand-ins
- refers-to: src/modules/dashboards/rivals.ts :: mount, demoAnalytics; rivals-charts.ts :: donut, bars, dumbbell, series; rivals.css; rivals-charts.css
- kind: rationale + gotcha
- logged: unreleased · 2026-12-19

`/dashboard/rivals` in the form.md dashboard style: six KPI cards (products, rivals, references, baselines, open source share of the non-Form products, verified share of the registry), a donut of products.list by kind, horizontal bars of the rivals named in the most comparisons, a dumbbell of each Form app against its best rival, and a database-style leaderboard with sort, kind filter and search. A row, or a bar, opens a peek that lists every comparison the rival appears in, its role and score there and how the Form app stands against it; `?rival=<id>` reopens it. Until the ANALYTICS agent's `loadAnalytics` is merged, `demoAnalytics` builds the same `Analytics` shape from `overview.get`, `comparisons.get` per app and `products.list`; swap the call in `mount`. It reads 47 comparisons, so on a loaded machine the page can take tens of seconds to fill; the KPIs, charts and table keep their final size meanwhile. A rival's average parity is the mean of its parity percentage over the comparisons that grade it (its reference percentage where it is a reference); a baseline is not a lane and has no score. `rivals-charts.ts` and `rivals-charts.css` stand in for `src/ui/charts` with the same `(host, opts) => { update, destroy }` calls; delete both and import from `../../ui/charts` once that lands (the bars chart takes an extra `onSelect`). Kind colours come from `--fb-series-1` to `-6` in kind order, read with fallbacks, so the donut, legend, chips and filter agree in every theme. The dumbbell and the table scroll inside fixed-height cards, so the page does not grow when the data arrives.

## Dashboards on analytics.get {#dashboards-analytics}

### every dashboard reads loadAnalytics; comparisons only where a page lists rows
- refers-to: src/engine/analytics.ts :: loadAnalytics; src/modules/parity/store.ts :: loadComparisons, BULK_PARALLEL; src/modules/parity/dashboard.ts; src/modules/dashboards/flows.ts, history.ts, rivals.ts, sources.ts, testing.ts; src/modules/home/view.ts :: paintFigures; backend app/parity/analytics.py :: LEVEL, change_day
- kind: decision
- logged: unify · 2026-12-19

The `demoAnalytics` stand-ins are gone. Overview, Flows and Rivals read `analytics.get` alone. History reads it for the totals, the up and down chart, sources and lanes, and reads the comparisons only for the change table, the upgrade, downgrade and newly graded split and the per-app chart. Sources reads it for the source total, kinds and publishers, and reads the comparisons for the source table, ages, publishers and cited cells. Testing reads the probe rows of tested apps only. Those reads go through `loadComparisons`, which shares the parity store's cache and runs at most four `comparisons.get` at once across the whole window. The home page paints its Sources, Grade changes and Lanes KPIs and the hero's source count from `analytics.get`; it still reads every comparison two at a time for its lists, reduced to summaries and not cached, for the memory reason above.

Numbers checked in the window against `analytics.get` on the 2026.12.19 release: sources 7,664, grade changes 1,912, lanes 196, Form app full 2,504 of 3,046 parity rows, 191 products compared (47 Form apps and 144 other lanes), 144 rivals by role (121, 20, 3). Overview's cell KPI is now `totals.cells` (13,992, every row and lane, untested included), named "Cells, every lane"; it used to subtract every lane's untested cells, which the analytics shape does not carry. A grade change from untested to a grade now counts as up, and from a grade to untested as down, in `series.grade_changes` (backend and client fallback alike), so History's Moved up and Moved down equal its Upgrades plus Newly graded and its Downgrades (1,742 and 170).

## One chart library {#charts-one-library}

### src/ui/charts takes over from every stand-in
- refers-to: src/ui/charts/bars.ts, histogram.ts, diverging.ts, donut.ts, core.ts :: clearAxes, charts.css; src/modules/parity/store.ts :: categoryScores, tallyOf, changesByDay, GRADE_POINTS
- kind: decision
- logged: unify · 2026-12-19

`parity/viz/`, `parity/appcharts.ts`, `dashboards/rivals-charts.*`, `sources-charts.ts` and `testing.charts.*` are gone; every page imports `../../ui/charts`. The library gained what they needed: bars take `value: null` (drawn empty, labelled n/a), per-bar `key`, `note` (an extra tooltip row) and `text` (its own value label), and `unit`, `onSelect` (click, Enter or Space on the active bar), `axis: false` (no value grid or ticks) and `labels: false` (no category labels) for the app page's lane cards; the histogram takes `overflow` (a last bin for everything past the domain, labelled with a plus), `threshold` (a dashed rule with its label; bins at or past it use `--fb-chart-warn`) and `valueLabels`; `diverging` is new, for Compare's per-category score difference, with negative bars in `--fb-chart-down` and signed value labels; a donut under 56 px radius takes the small centre type. The app page's data helpers moved to the parity store. Charts whose stand-in drew a legend above the plot now get 32 px more height, because the library's legend sits inside the chart's own box; pages that draw their own legend pass `legend: false`. Testing's outcome bars and donut now use the outcome colours of their own legend (the stand-in coloured them by series order).

## The Form app icons everywhere {#app-icons}

### One helper for every Form app icon
- refers-to: src/ui/appicon.ts :: appIcon, setAppIcon, hasAppIcon, appIconFile; src/ui/appicon.css; src/modules/parity/board.ts :: appIcon, patchIcon
- kind: decision
- logged: app-icons · 2026-12-19

Every Form app is drawn from `public/app-icons/<id>.png` through `appIcon(id, name, size, opts)`, which returns a span sized by `--fb-ico` holding an `<img>` with width and height set, async decoding and lazy loading unless `eager` (the sidebar, the home strip, the app page title, Compare's chips, the podium, the stage tabs and search). The tile, not the image, owns the size, so a slow or broken image never moves anything. A failed load, or an id with no file, turns the tile into the old hue tile with the app's initial (`is-bare`, `data-initial`); a tile made before its id is known (`data-app=""`) stays invisible. The registry ids that differ from the file names are mapped in `ALIAS` (`formai` is FormPortal, `formslide` is FormDeck); ids with no file (FormBench, FormHub, FormCompiler) go straight to the hue tile without a request. `setAppIcon` patches a tile in place and skips work when the id and name are unchanged. Rival products keep their dots and plain names. The stage tab's hue dot in the FormDirector view is now the icon (one call there); the stage card has no icon, since it would take more than one line in that file.
