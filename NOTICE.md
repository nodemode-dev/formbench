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
| formai-parity release 2026.12.18 (`data/release/formai-parity-2026.12.18.json` and its `.sha256`) | MIT, NodeAgentc, Inc. | the parity data FormBench loads when nothing newer is cached; newer releases come from formai.wiki and are kept in the data folder |
| Bricolage Grotesque, Instrument Sans, JetBrains Mono (`@fontsource-variable`) | SIL OFL 1.1 | interface type |
| Inter (`frontend/public/fonts/`, licence in `LICENSE-Inter.txt`) | SIL OFL 1.1 | interface type |
| Vite, TypeScript, @types/markdown-it (build only) | MIT, Apache-2.0 | building the window; not shipped |
| pytest 9.1.1 (with iniconfig, packaging, pluggy, pygments) | MIT (pytest, iniconfig, pluggy), Apache-2.0 OR BSD-2-Clause (packaging), BSD-2-Clause (pygments) | runs `backend/tests` in CI (`backend/requirements-test.txt`); development only, never installed in the app |
| Playwright for Python 1.63.0 | Apache-2.0 | runs the window smoke in `frontend/tests/window` in CI; development only, never installed in the app |
| Tauri 2 (`tauri`, `tauri-build`) and its Rust dependencies | MIT or Apache-2.0 | the desktop app's shell and window (`src-tauri/`) |
| tauri-plugin-single-instance | MIT or Apache-2.0 | one FormBench window per computer: opening it again focuses the open one |
| Tauri CLI (`@tauri-apps/cli`, build only) | MIT or Apache-2.0 | bundling the desktop app and making its icons from `assets/`; not shipped |
| PyInstaller (build only) | GPL-2.0-or-later with the PyInstaller bootloader exception | freezing the engine into one program for the desktop app; the exception allows the frozen engine to be distributed under FormBench's own licence, and PyInstaller itself is not shipped; its bootloader starts the frozen engine, and its licence text is in `THIRD-PARTY-NOTICES.txt` |

The fonts are shipped unmodified under their own names, with their licence texts. Every new dependency, font or data file gets a row here before it is used.

The full licence texts of everything the app ships (the Python runtime, the PyInstaller bootloader that starts the frozen engine, every Python package frozen into it with their own dependencies, the JavaScript packages and fonts built into the window, and every Rust crate compiled into the shell) are in `THIRD-PARTY-NOTICES.txt`. It is written by `python3 setup/notices.py` and checked in CI by `python3 setup/notices.py --check`; the installers carry it beside `LICENSE` and `NOTICE.md`, the engine is frozen with it, and the window shows it under Settings > About. FormBench downloads no third-party binaries. Crates published without a licence file take their texts from `setup/licence_texts/`, copied from each upstream repository (or, where none exists upstream, the SPDX text) with a `SOURCE.txt` naming every file's origin.

## Adapted from FormDirector (not Apache-2.0)

The test stage adapts code from FormDirector, NodeAgentc, Inc.'s own app. Those files keep FormDirector's licence, the NodeAgentc Revenue-Limited License 1.0 (a source-available licence, not an open source one), whose text is the `LICENSE` file in each folder below. Everything else in FormBench, including the stage's engine commands in `backend/app/engine/cmd_stage.py` and `docs/TEST-STAGE.md`, is Apache-2.0.

| Work | Licence | Where |
| --- | --- | --- |
| FormDirector 0.14.1 (nodemode-dev/formdirector at d2d9561): app discovery, FormPortal's installed-apps record, starting and stopping an app, its window address and `frame_check` (`backend/app/services/family.py`, `backend/app/services/portal.py`) | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `backend/app/stage/` |
| FormDirector 0.14.1's family list (`backend/app/data/family.json`, itself from FormAnything's `kit/family.json`): each Form app's id, name and default ports, as a table | NodeAgentc Revenue-Limited License 1.0 as FormDirector ships it, Copyright 2026 NodeAgentc, Inc. | `backend/app/stage/apps.py` |
| FormDirector 0.14.1's Studio (`frontend/src/ui/studio-view.ts`, `studio-link.ts`): the frame holder, its sandbox and permissions, the status card and Open outside | NodeAgentc Revenue-Limited License 1.0, Copyright 2026 NodeAgentc, Inc. | `frontend/src/modules/stage/` |

## Trademarks

FormBench grades the Form apps against other products and names them in its data. Adobe, Acrobat, After Effects, Audition, Bridge, Creative Cloud, Illustrator, InDesign, Lightroom, Media Encoder, Photoshop, Substance 3D Painter, Adobe Express and Adobe Podcast are either registered trademarks or trademarks of Adobe in the United States and/or other countries. Apple, Photos, Compressor, Keynote, Numbers and Xcode are trademarks of Apple Inc. PowerPoint, Word and Excel are trademarks of the Microsoft group of companies. Google Slides, Google Docs and Google Sheets are trademarks of Google LLC. Docker is a trademark of Docker, Inc. IBM is a trademark of International Business Machines Corporation. LibreOffice is a trademark of The Document Foundation.

The other products named in the grades are trademarks of their owners: ACE Studio, ACE-Step, Ableton Live, Affinity, anthropics/skills and Claude Marketplace (Anthropic), ArmorPaint, Composio, ContextForge, LibreChat, MetaMCP, SkillsMP, skills.sh, TypingMind, Audacity, Autodesk Access, Autograph, BeeRef, Blender, Canva, CapCut, claude.ai, Concat, darktable, DeckCraft, Descript, DesignCraft, EffectCraft, ElevenLabs, FL Studio, Flame, Forgejo, Framer, Fusion, GIMP, Gitea, GitHub, GitLab, HandBrake, Immich, Inkscape, JetBrains Toolbox, Krita, LightCraft, Milanote, Nomad Sculpt, Notion, Nuke, PdfCraft, PhotoCraft, Photon, Pro Tools, PureRef, RX, salt.md, Setapp, Shutter Encoder, SoundCraft, Suno, UltraMock, vectorcraft, Webflow and ZBrush.

The formai-parity release in `data/release/` names these further products, trademarks of their owners as formai-parity's own NOTICE records them: AccuRIG, Adobe After Effects, Adobe Audition, Adobe Creative Cloud, Adobe Illustrator, Aider, Alfred, AniCraft, Anki, Apple Numbers, Apple Photos and Adobe Bridge, Argos Translate, ArtCraft, Audacity 3, Audacity 4, Auto-Rig Pro, Avid Pro Tools, Avogadro 2, bolt.diy, BrickLink Studio, Bricksmith-M, Buffer, CADCraft, Cascadeur, Charles Proxy, ChemDraw Professional, Citavi, Claude Context, ComfyUI, Craft Anything, DataWarrior, DepthFlow, Docker MCP Gateway, Duolingo, Dyad, EndNote, Excel and Google Sheets, Extension.js, F3D, Figma, File Converter, Firefox Translations, Flow Launcher, FontCraft, FontForge, FontLab, Fontra, FreeCAD, Fusion (Blackmagic Fusion, built into DaVinci Resolve), Ghost, Glyphr Studio, Glyphs, GnuCash, Google Translate, Grok Build (formerly Cursor), Hugo, IconJar, Immersity AI, InDesign and Affinity, Inochi Creator, InvokeAI, iw3 (nunif), JabRef, JetBrains Toolbox App, Kdenlive, Ketcher, KeyShot Studio, Kooha, Krita AI Diffusion, LDCad, LeoCAD, LibreOffice Calc, LibreOffice Writer, LibreTranslate, Lightroom Classic, Little Snitch, Live2D Cubism Editor, Loom, LuxCoreRender, Manager (Desktop Edition), Marvelous Designer, Maxon ZBrush, Mendeley Reference Manager, Mesh2Motion, Microsoft PowerToys, mitmproxy, Mixamo, Mixpost Lite, Motion Canvas, nijigenerate, OBS Studio, OpenSnitch, OpenToonz, Paperpile, Pencil2D, Permute, Postiz, PostyBirb, PowerPoint, Keynote and Google Slides, Procreate Dreams, Publii, PureRef and Milanote, Quick Look (macOS), QuickBooks Online, QuickLook (Windows), Raycast, Repomix, Revideo, Rhino, RX 12, Seamly2D, Serena, ShareX, Shotcut, Sniffnet, SolidCraft, SOLIDWORKS, SolveSpace, Squarespace, SwarmUI, Synfig Studio, Tryton, Ulauncher, UXP Developer Tool, Valentina, VectorCraft, VisionDepth3D, Visual Studio Code, VSCodium, web-ext, Wireshark, Wix, Word and Google Docs, WordPress, WXT, Xero, XnConvert, Zed and Zotero.

The names are used only to say what each grade compares against. FormBench is internal and shows its grades only to signed-in accounts. *FormBench is not affiliated with or endorsed by any of these owners.*
