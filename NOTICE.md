# NOTICE

FormBench
Copyright 2026 NodeAgentc, Inc.

Licensed under the Apache License, Version 2.0. See `LICENSE`.

## Dependencies

FormBench's own code, data and art are NodeAgentc, Inc.'s: the engine and window, the parity grades in `data/`, the parity trackers v3.1 and v5.16 and FormPortal's product list in `data/legacy/`, the icon set in `design/icons.json`, and the mark in `assets/` and `frontend/public/favicon.svg` (built from the Form apps' own icons by `assets/icon_src/`). Its dependencies, with the licences their package metadata declares:

| Package | Licence | Used for |
| --- | --- | --- |
| FastAPI | MIT | the engine's HTTP routes |
| Uvicorn | BSD-3-Clause | the engine's server |
| SQLAlchemy | MIT | the database |
| Alembic | MIT | installed with the engine; not used: the engine adds missing tables and columns itself (`app/core/migrate.py`) |
| HTTPX | BSD-3-Clause | GitHub sign-in, tickets and the app catalogue |
| python-multipart | Apache-2.0 | attachment uploads |
| MCP Python SDK (`mcp`) | MIT | the MCP server |
| py_webauthn (`webauthn`) | BSD-3-Clause | passkeys |
| PyJWT | MIT | GitHub App tokens |
| cryptography | Apache-2.0 or BSD-3-Clause | the RS256 signature on GitHub App tokens (through PyJWT) |
| markdown-it | MIT | report and comment text |
| @xterm/xterm 6.0.0, @xterm/addon-fit 0.11.0 | MIT | the terminal in the agent dock |
| ptyprocess 0.7.0 (macOS, Linux) | ISC | the dock's pseudo-terminals |
| pywinpty 3.0.5 (Windows only) | MIT; its wheel carries winpty (MIT, Ryan Prichard) and `OpenConsole.exe` and `conpty.dll` from Windows Terminal (MIT, Microsoft) | the same on Windows |
| formai-parity release 2026.12.30 (`data/release/formai-parity-2026.12.30.json` and its `.sha256`) | MIT, NodeAgentc, Inc. | the parity data FormBench loads when nothing newer is cached; newer releases come from formai.tools and are kept in the data folder |
| The Form apps' icons (`frontend/public/app-icons/`, 47 files at 128 px): the Form family icon sheet v4.0, except FormAnything, FormSurface, FormSculpt and FormMark, which come from their own repositories' assets | NodeAgentc, Inc.'s own art | every Form app in the window: the sidebar, home, board, rankings, comparison pages, Compare, the stage tabs, the dashboards and search (`src/ui/appicon.ts`) |
| Bricolage Grotesque, Instrument Sans, JetBrains Mono (`@fontsource-variable`) | SIL OFL 1.1 | interface type |
| Inter (`frontend/public/fonts/`, licence in `LICENSE-Inter.txt`) | SIL OFL 1.1 | interface type |
| Vite, TypeScript, @types/markdown-it (build only) | MIT, Apache-2.0 | building the window; not shipped |
| pytest 9.1.1 (with iniconfig, packaging, pluggy, pygments) | MIT (pytest, iniconfig, pluggy), Apache-2.0 OR BSD-2-Clause (packaging), BSD-2-Clause (pygments) | runs `backend/tests` in CI (`backend/requirements-test.txt`); development only, never installed in the app |
| Playwright for Python 1.63.0 | Apache-2.0 | runs the window smoke in `frontend/tests/window` in CI; development only, never installed in the app |
| Tauri 2 (`tauri`, `tauri-build`) and its Rust dependencies | MIT or Apache-2.0 | the desktop app's shell and window (`src-tauri/`) |
| tauri-plugin-single-instance | MIT or Apache-2.0 | one FormBench window per computer: opening it again focuses the open one |
| Tauri CLI (`@tauri-apps/cli`, build only) | MIT or Apache-2.0 | bundling the desktop app and making its icons from `assets/`; not shipped |
| PyInstaller (build only) | GPL-2.0-or-later with the PyInstaller bootloader exception | freezing the engine into one program for the desktop app; the exception allows the frozen engine to be distributed under FormBench's own licence, and PyInstaller itself is not shipped; its bootloader starts the frozen engine, and its licence text is in `THIRD-PARTY-NOTICES.txt` |
| Chaquopy 17.2.0, AndroidX (AppCompat, Activity, Core, WebKit), Kotlin standard library 2.2.21 | MIT; Apache-2.0; Apache-2.0 | Android app only (`android/`): Chaquopy embeds CPython 3.13 (PSF-2.0, with OpenSSL 3, SQLite, bzip2 and xz) to run the engine; the APK's own notices are written by `setup/notices_android.py` |
| wsproto 1.3.2, h11 0.16.0 | MIT | the engine's server on Android, without native parts (`backend/requirements_android.txt`); wsproto also in the engine's tests, and in no desktop build |

The fonts are shipped unmodified under their own names, with their licence texts. Every new dependency, font or data file gets a row here before it is used.

The full licence texts of everything the app ships (the Python runtime, the PyInstaller bootloader that starts the frozen engine, every Python package frozen into it with their own dependencies, the JavaScript packages and fonts built into the window, and every Rust crate compiled into the shell) are in `THIRD-PARTY-NOTICES.txt`. It is written by `python3 setup/notices.py` and checked in CI by `python3 setup/notices.py --check`; the installers carry it beside `LICENSE` and `NOTICE.md`, the engine is frozen with it, and the window shows it under Settings > About. FormBench downloads no third-party binaries. Crates published without a licence file take their texts from `setup/licence_texts/`, copied from each upstream repository (or, where none exists upstream, the SPDX text) with a `SOURCE.txt` naming every file's origin.

## Shared with the Form family (Apache-2.0)

The agent dock, the start screen and the Android app are the Form family's own, NodeAgentc, Inc.'s code under Apache-2.0, the licence of this repository.

| Files | Taken from |
| --- | --- |
| `frontend/src/dock/` (dock module 2.4.2, every file unchanged and held to its `MANIFEST.json`) | FormPDF 0.75.0 (nodemode-dev/formpdf at 127af64); the module comes from FormVis |
| `backend/app/dock/agent_lookup.py` (the finder for agent programs, 1.2.2, unchanged and held to its hash in `setup/agents.py`) | FormShot, the same file in FormPDF |
| `backend/app/dock/terminal.py`, `backend/app/dock/programs.py`, `backend/app/dock/chat.py`, `backend/app/routers/dock.py`, `frontend/src/modules/agent-dock/` | written for FormBench after FormLit 0.64.2 (nodemode-dev/formlit at b8c82b5): `engine/terminal.py`, `engine/claude_code.py`, `engine/agent_programs.py`, `routers/terminal_socket.py`, `src/dock-adapter.ts` |
| `src-tauri/src/reveal.rs`, `src-tauri/splash/`, `frontend/src/app/reveal.ts` (the start screen, and the window shown once its first page is drawn) | written for FormBench after FormVis 2.18.2 (nodemode-dev/formvis): `src-tauri/src/reveal.rs`, `frontend/public/splash.html` |
| `android/`, `setup/build_android`, `setup/android_wheels.py`, `setup/notices_android.py`, `backend/formbench_android.py`, `backend/app/routers/android.py`, `frontend/src/app/android.ts`, `setup/licence_texts/android/` | written for FormBench after FormCel 0.52.1's Android app (nodemode-dev/formcel); the licence texts are copied unchanged |

`python3 setup/agents.py --check` fails when one of the unchanged files differs.

## Adapted from FormDirector (not Apache-2.0)

The test stage adapts code from FormDirector 0.16.0 (nodemode-dev/formdirector at 3878b27, the merge of its 0.16.0 release commit 1974fb1), NodeAgentc, Inc.'s own app; it was first adapted from FormDirector 0.14.1 (d2d9561) and brought up through 0.15.3 (d566ea6) to 0.16.0, whose licence text is unchanged. The nine files below keep FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0 (a source-available licence, not an open source one). They are the only code and data in `backend/app/stage/` and `frontend/src/modules/stage/`; those two folders hold nothing else but their `README.md`, `HASHOUT_LOG.md`, `LICENSE` and an empty `__init__.py`. The built engine and window contain this FormDirector-licensed code. The licence's full text ships in `THIRD-PARTY-NOTICES.txt` (its first section, `adapted: FormDirector 0.16.0`), which the installers carry; in the source tree it is also the `LICENSE` file in each of the two folders, copied from `setup/licence_texts/adapted/FormDirector-0.16.0/LICENSE`, and `python3 setup/notices.py --check` fails if any of these differ or a code file in those folders is not listed here.

| File | Licence | Adapted from FormDirector 0.16.0 |
| --- | --- | --- |
| `backend/app/stage/family.py` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `backend/app/services/family.py`: app discovery, starting and stopping an app (an install's bundled engine alone, by its launch recipe, with the claim code or key its own shell would give it), probes that count a port only when it names the app, its window address, base, outside address and claim link, `frame_check` |
| `backend/app/stage/frame_proxy.py` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `backend/app/services/frame_proxy.py`: the loopback relay on ports 47300 to 47399 that shows an engine which refuses frames, letting only FormBench's own window origins frame it. The part that adds the guide's script tag to the page and names the commands it sees is FormBench's own (`backend/app/engine/stage_page.py`, Apache-2.0) |
| `backend/app/stage/guide.js` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `frontend/src/dock/tour.ts` and the `.ft-tour` rules in `frontend/src/dock/dock.css`: the ring around a control and the step card beside it (step n of total, title, text, Close, Back, Next), where the card goes and how both follow the control. Finding the controls, opening them, noticing what the person did and the messages to the Stage are FormBench's own code placed under the same licence so the file has one. The relay serves it into the app's window on the Stage |
| `backend/app/stage/family_engines.json` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `backend/app/data/family_engines.json`: how each installed Form app's engine is started alone and how its window is let in, read from each app's own desktop shell |
| `backend/app/stage/portal.py` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `backend/app/services/portal.py`: FormPortal's installed-apps record and each install's program |
| `backend/app/stage/apps.py` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | the family list in `backend/app/data/family.json` (each app's id, name and default ports) and the split of an app's ports into window and engine port in `family.apps()`. FormDirector took that list unchanged from FormAnything's app kit (`kit/family.json`, Apache-2.0) and changed one entry, FormMark's ports; the list itself is also available under Apache-2.0 from FormAnything's kit |
| `frontend/src/modules/stage/theme.ts` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `frontend/src/ui/frame-theme.ts`: the theme message posted to each frame's own origin, with the same fields (`type`, `follow`, `theme`, `light`, `accent`, `tokens`) and FormBench's own `source` |
| `frontend/src/modules/stage/live.css` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | the Live group's rules in `frontend/src/styles/studio.css`: the Live and All apps labels with their counts and the tint of a running app's tab, restated in FormBench's tokens |
| `frontend/src/modules/stage/view.ts` | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | the Studio's frame holder (`frontend/src/ui/studio-view.ts`, `studio-link.ts`): its sandbox and permissions, the kept hidden frames, the status card, Reload from the frame's base and Open outside at the app's own address, and the tab strip's Live group (`studio-view.ts` in 0.16.0). The rest of the file, the Stage page around it, is FormBench's own code placed under the same licence so the file has one |

Everything else in FormBench is Apache-2.0, including the stage's own code outside those folders: the engine commands (`backend/app/engine/cmd_stage.py`), FormPortal's catalogue ids (`backend/app/engine/stage_ids.py`), the relay's page handling (`backend/app/engine/stage_page.py`), the opening of an AppImage (`backend/app/engine/stage_image.py`), the page's loader, test bridge, types, checks dock, guided benchmark, picture picker, progress meter and styles (`frontend/src/modules/stage-bench/`), the guide checker (`setup/guide_check.py`, `setup/guide_check.mjs`) and `docs/TEST-STAGE.md`.

### Shared with FormDirector, kept Apache-2.0

`backend/app/core/local_guard.py` (FormBench v0.9.4 and v0.9.5, October 2026, before the stage) is about 80% the same as FormDirector's `backend/app/core/guard.py`: the loopback host list, the host and origin helpers, the origin check and the ASGI middleware skeleton. It predates the stage and looks like the Form family's shared engine boilerplate rather than code taken from FormDirector, so it stays Apache-2.0 and is not listed above. Whether it needs a row of its own is an open question for the owner.

## Trademarks

FormBench grades the Form apps against other products and names them in its data. Adobe, Acrobat, After Effects, Audition, Bridge, Creative Cloud, Illustrator, InDesign, Lightroom, Media Encoder, Photoshop, Substance 3D Painter, Adobe Express and Adobe Podcast are either registered trademarks or trademarks of Adobe in the United States and/or other countries. Apple, Photos, Compressor, Keynote, Numbers and Xcode are trademarks of Apple Inc. PowerPoint, Word and Excel are trademarks of the Microsoft group of companies. Google Slides, Google Docs and Google Sheets are trademarks of Google LLC. Docker is a trademark of Docker, Inc. IBM is a trademark of International Business Machines Corporation. LibreOffice is a trademark of The Document Foundation.

The other products named in the grades are trademarks of their owners: ACE Studio, ACE-Step, Ableton Live, Affinity, anthropics/skills and Claude Marketplace (Anthropic), ArmorPaint, Composio, ContextForge, LibreChat, MetaMCP, SkillsMP, skills.sh, TypingMind, Audacity, Autodesk Access, Autograph, BeeRef, Blender, Canva, CapCut, claude.ai, Concat, darktable, DeckCraft, Descript, DesignCraft, EffectCraft, ElevenLabs, FL Studio, Flame, Forgejo, Framer, Fusion, GIMP, Gitea, GitHub, GitLab, HandBrake, Immich, Inkscape, JetBrains Toolbox, Krita, LightCraft, Milanote, Nomad Sculpt, Notion, Nuke, PdfCraft, PhotoCraft, Photon, Pro Tools, PureRef, RX, salt.md, Setapp, Shutter Encoder, SoundCraft, Suno, UltraMock, vectorcraft, Webflow and ZBrush.

The formai-parity release in `data/release/` names these further products, trademarks of their owners as formai-parity's own NOTICE records them: AccuRIG, Adobe After Effects, Adobe Audition, Adobe Creative Cloud, Adobe Illustrator, Aider, Alfred, AniCraft, Anki, Apple Numbers, Apple Photos and Adobe Bridge, Argos Translate, ArtCraft, Audacity 3, Audacity 4, Auto-Rig Pro, Avid Pro Tools, Avogadro 2, bolt.diy, Bonsai, BrickLink Studio, Bricksmith-M, Buffer, CADCraft, CadCraft Studio, Cascadeur, Charles Proxy, ChemDraw Professional, Citavi, Claude Context, ComfyUI, Craft Anything, DataWarrior, DepthFlow, Docker MCP Gateway, Duolingo, Dyad, EndNote, Excel and Google Sheets, Extension.js, F3D, Figma, File Converter, Firefox Translations, Flow Launcher, FontCraft, FontForge, FontLab, Fontra, FreeCAD, Fusion (Blackmagic Fusion, built into DaVinci Resolve), Ghost, Glyphr Studio, Glyphs, GnuCash, Google Translate, Grok Build (formerly Cursor), Hugo, IconJar, Immersity AI, InDesign and Affinity, Inochi Creator, InvokeAI, iw3 (nunif), JabRef, JetBrains Toolbox App, Kdenlive, Ketcher, KeyShot Studio, Kooha, Krita AI Diffusion, LDCad, LeoCAD, LibreOffice Calc, LibreOffice Writer, LibreTranslate, Lightroom Classic, Little Snitch, Live2D Cubism Editor, Loom, LuxCoreRender, Manager (Desktop Edition), Marvelous Designer, Maxon ZBrush, Mendeley Reference Manager, Mesh2Motion, Microsoft PowerToys, MitCad, mitmproxy, Mixamo, Mixpost Lite, Motion Canvas, nijigenerate, OBS Studio, Open CAD Studio, Open PDF Studio, OpenSnitch, openswx, OpenTakeoff, OpenToonz, Paperpile, Pencil2D, Permute, Postiz, PostyBirb, PowerPoint, Keynote and Google Slides, Procreate Dreams, Publii, PureRef and Milanote, Quick Look (macOS), QuickBooks Online, QuickLook (Windows), Raycast, Repomix, Revideo, Rhino, RX 12, Seamly2D, Serena, ShapeCraft, ShareX, Shotcut, Sniffnet, SolidCraft, SOLIDWORKS, SolveSpace, Squarespace, SwarmUI, Synfig Studio, Tryton, Ulauncher, UXP Developer Tool, Valentina, VectorCraft, VisionDepth3D, Visual Studio Code, VSCodium, web-ext, Wireshark, Wix, Word and Google Docs, WordPress, WXT, Xero, XnConvert, Zed and Zotero.

The agent dock names the programs it can start: Claude Code (Anthropic), Codex (OpenAI), Cursor (Anysphere), Antigravity (Google), Grok Build (xAI), OpenCode and Ollama, trademarks of their owners. Android is a trademark of Google LLC. FormBench ships none of them, and draws its own pictures for them.

The names are used only to say what each grade compares against, or which program a button starts. *FormBench is not affiliated with or endorsed by any of these owners.*
