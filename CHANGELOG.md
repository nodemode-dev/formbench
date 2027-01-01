# Changelog

What changed in FormBench, for the people who use it. This file starts with 0.15.0.

## v0.17.1 · 2026-12-31

### Changed

- While you link GitHub, FormBench says what GitHub will show: a place in Iowa, which is the formai.tools server and not you, and the name nodemode-dev on the button. Only authorize it if you pressed Link GitHub yourself.

## v0.17.0 · 2026-12-31

### New

- **Link your GitHub account**, if you want to: Your settings, GitHub. A benchmark you submit while it is linked is marked as coming from an account GitHub confirmed, for the reviewers and, once it is verified, on formai.tools. FormBench asks GitHub for no permissions, and only your GitHub name and account number are kept. Testing and submitting work without it, as before, and a reviewer still has to verify every benchmark.
- **A start screen**, as in the other Form apps: a small card with FormBench's icon while it starts, and then the window with its first page in it. FormBench for Android has one too.

### Changed

- The search field stands on the left of the top bar.
- Your settings no longer have the Sign-in page, which belonged to the website and did nothing in the app.

### Fixed

- When FormBench cannot start, the message stands in a window you can move and close.

## v0.16.0 · 2026-12-30

### New

- **The agent dock works like the other Form apps'.** Three buttons in the top bar open Claude Code, a chat with Claude and a terminal. The chat answers in the dock, asks there before it runs or changes something, and can go on as Claude Code in a terminal. More agents holds Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama, and installs a missing one with its maker's own line. The View menu has the three as well.
- **FormBench for Android** (Android 14 or newer, 64-bit Arm): the same window and grades on tablets, Samsung DeX, Chromebooks and phones. Start opens the Form app you test beside FormBench, and you record what you saw in FormBench. The agent dock and reviewing stay on the desktop.

### Changed

- FormBench remembers more between starts: the theme, the folded sidebar, and the agent dock with its place and size. Before, a new start could forget them.
- The numbers on Home take two columns when the dock stands on the right.

## v0.15.1 · 2026-12-30

### Changed

- **Everyone starts as a tester.** FormBench showed Moderation and Admin to whoever opened it. They are now only for the two people who review benchmarks, and they appear once formai.tools has accepted the reviewer's key: Preferences, Account, "I review benchmarks for FormAI". A copy that had them loses them at its first start and keeps all its sessions, notes and settings. Sending a benchmark, saving it as a file, changing the state of your own reports, starting a poll and looking for new grades work for everyone, as before.
- **The licences are in the About window.** Its sections open one at a time: what leaves this computer, FormBench's licence, the test stage's licence and the third-party notices. They are no longer in your settings. On a Mac, "About FormBench" in the menu opens the same window.
- **The sidebar reaches the top of the window**, and the page's name no longer stands beside the search field.
- **The links at the bottom of the sidebar are FormPortal's**: the site, GitHub, YouTube, both Reddit pages, Discord, Instagram, Threads, TikTok and X.

### Fixed

- **Links open in your own browser.** In the desktop app a link to a site opened nothing, or opened inside FormBench.
- "About" and "Choose Theme" in the menus open their own page of the Preferences, not the first one.
- In a narrow window the last links of the sidebar are no longer cut off.

### Added

- A code of conduct, a contributing guide and a security policy.

## v0.15.0 · 2026-12-30

0.14.0 was never published. Its work is part of this release and has its own list below.

### New

- **Choose what to test.** A session can hold everything, only what is Full, Partial or Missing today (any mix of the three), or the categories you pick. The dialog says how many checks that is and how many have a guide in the app. The Stage has the same choice, and the guided benchmark follows it. For a missing feature without a guide it asks: is it still missing in this version?
- **Two sessions side by side.** You can have a session of the missing features open beside one of everything. Before, you were given the one that was already open.
- **Suggest something on any check.** How it should work, a setting that should exist, a grade that looks wrong, or a check that is unclear. You can write it before you have marked the check, and it is saved while you type. You see your suggestions when you finish and before you submit, and you can leave any of them out. On formai.tools they stay hidden until a reviewer has verified the benchmark, as notes do.
- **An agent dock.** The robot button in the top bar, or `Ctrl+J` (`Cmd+J` on a Mac), opens a terminal at the bottom or the right of the window with a shell, Claude Code, Codex, OpenCode, Grok Build, Cursor and Antigravity, whichever are on your computer. Nothing in it starts by itself. An agent there runs as you, with your files.
- **Agents can run a whole benchmark.** After your yes an agent opens the app on the Stage and stops it again, and what it records shows in the window at once. A skill, `formbench-test`, teaches it the run. It cannot send or review a benchmark.
- **New grades.** The data of 30 December 2026 is built in: 47 comparisons with 284 products. FormCAD is graded at 1.4.0 against twelve open apps, with 34 new features beyond SOLIDWORKS.

### Changed

- Sending or reviewing a benchmark from the command line asks you first, in the open window or, without one, by a typed word in a terminal.
- A FormBench window in a browser can submit and review only when it was opened from the link the engine printed. The desktop app needs nothing.
- A comparison with many apps shows the ranked ones first. One press adds those that are there for reference.
- A feature an app does not have is called Missing everywhere, on the pages, in the notices and in the rivals export. It was None in most places. Agents and the data files still say `none`.
- If you run FormBench from its source, run `./formbench install` once: the dock needs new packages.

### Fixed

- **"Everything" was not everything.** With the data of 26 December, test sessions and the Stage offered 145 checks that had been retired and 3 that are only for reference, and left out 61 checks of features beyond the replaced product. With older data it was fewer. The official grades were not affected. Sessions you have open are corrected at the first start, and nothing you recorded is removed.
- **An app on the Stage no longer closes when an agent connects.** The same happened when a second FormBench window opened. What a crash leaves running is still closed at the next start.
- **An agent can hand in a real log.** A log, a summary or a note that is too long for the question shows its beginning and says how much more there is. Before, it was refused.
- What you typed in the last moment before leaving a page is kept, in a session and on the Stage.
- Two notes that arrive at the same moment are both kept.
- An agent that is refused is no longer told to get a stronger access token.
- Commands in the steps of a check look like commands, without stray backticks.
- `formbench run mcp` and `formbench --mcp` start the MCP server as `formbench mcp` does. Before, they opened a window. With `--check` you get the version and the number of tools as one line.
- Builds on a Mac use the same package versions as the other systems.
- `formbench.bat desktop build` hands its arguments on to the build.
- The start dialog could fill in an older version of an app than the table beside it showed.
- A note can be emptied. Before, the old text came back.
- The start dialog no longer closes, and loses what you typed, when the version is missing.
- After you submit, the page stays at the answer.
- In a narrow window the buttons in the Test table, the session's bar and the steps beside the Stage are no longer cut off.
- Ten pages showed an id instead of a name for a product the app is also used instead of, such as "rhino" on FormCAD's.

### From 0.14.0, first published here

- **Guided benchmark.** On the Stage a guide opens the menus and windows a check needs in the real app, rings the control and goes on when you have used it.
- **Submit to formai.tools.** Send a finished session, or save it as a file. The page shows every row before it goes. A benchmark is Verified only after a review by nodemode-ai or gbarnai; testers who agree are information.
- **The product you use now is in every table and chart,** beside the Form app and its open rivals.
- **Parity and Beyond are two grades.** Beyond is what an app has that the replaced product lacks. The two are never added.
- **Three sources for a full grade.** A grade with fewer has an asterisk and counts half, for the Form apps and their rivals alike. A rank needs 90 percent of the features graded.
- Every score names the version it was given to, and says when a newer one is out.
- One table of apps to test, new dashboards, and grades that update from formai.tools.
- Apps installed as an AppImage or a deb open on the Stage.

### Not tried yet

- The installed app on macOS and Windows, with the dock and the new Stage.
- A real agent in the dock. It was tried with a stand-in.
- Sending to the real formai.tools. It was tried with a stand-in for the site.
