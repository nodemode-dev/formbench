# Contributing to FormBench

Thank you for helping. FormBench grades every Form app against the software it is used
instead of, and it gets better through real testing and real contributions.

## Where to start

- **Test an app.** It needs no code: open an app on the Stage, press Start guided
  benchmark, and submit the session when you are done. It appears on
  [formai.tools/benchmarks](https://formai.tools/benchmarks/) as awaiting review.
- **Report what goes wrong.** A clear bug report, with steps, the version and your
  platform, is one of the most useful things you can give. Say which app was on the
  Stage, if one was.
- **A grade that looks wrong** is worth an issue too. Name the app, the capability and
  its version, and link what shows it: the vendor's documentation, a release note, or
  the steps in the running app.
- **Look at the open issues.** Comment on one before starting larger work, so nobody
  builds the same thing twice.

## Setting up

Clone the repository and run `./formbench_oc_install`, then `./formbench` (or
`formbench_oc_install.bat` and `formbench.bat` on Windows). The first makes the
engine's environment and installs the window's packages; the second starts the engine on
port 8280 and the window on port 5280, and prints the link that opens it.
`./formbench desktop` opens the desktop window and needs Rust. The README's "Run it from
source" has the details and the requirements.

The code lives in:

| Folder | What is there |
| --- | --- |
| `backend/app/engine` | the command registry and every command the window, the command line and agents call (Python) |
| `backend/app` | the domains those commands work on: parity, testing, submissions, reports, social, accounts |
| `frontend` | the window (TypeScript, Vite) |
| `src-tauri` | the desktop shell (Rust, Tauri): the window, the menus, starting and stopping the engine |
| `backend/app/stage`, `frontend/src/modules/stage` | the test stage, adapted from FormDirector and under its own licence |
| `data` | the parity release that ships with the app |

The conventions and the seams between these are in
[`.docs/wiki/Contracts.md`](.docs/wiki/Contracts.md).

## Before you open a pull request

Run the same checks CI runs:

```sh
(cd frontend && npm ci && npm audit --audit-level=low && npm run typecheck && npm run build)
pip install -r backend/requirements.txt -r backend/requirements-test.txt
(cd backend && python -m pytest tests -q)
python setup/notices.py --check
```

CI also starts the engine, opens the built window in a browser, checks the shell scripts
with `bash -n`, and refuses an em dash in tracked Markdown or an emoji in any tracked
text.

- Keep each pull request to one change, with tests for what it adds or fixes.
- Write commit subjects in Conventional Commits: `feat(stage): ...`,
  `fix(submissions): ...`, `docs(...)`. Leave the version alone; the maintainer bumps it
  when releasing.
- Source files carry no comments. Put what a reader needs to know in the
  `HASHOUT_LOG.md` beside the code.
- The engine listens on 127.0.0.1 only, and nothing leaves the computer until the person
  sends it. Keep both true.
- A tester's result never changes an official grade. Grades come from the data release.
- Every new dependency, binary, font or data file gets a row in `NOTICE.md` before it
  is used, and every new product a comparison names joins its trademark lines.

## Maintainers

FormBench is maintained by:

- the [nodemode-dev](https://github.com/nodemode-dev) organisation on GitHub
- [@nodemode-ai](https://github.com/nodemode-ai)
- [@gbarnai](https://github.com/gbarnai)

Reach them through issues and pull requests. They are also the two people who review
submitted benchmarks.

## How changes land

Fork the repository and open a pull request into `main`. A maintainer merges it when the
checks pass and the change has been reviewed.

## Credit for your work

What you write stays yours on GitHub: your commits, your name in the Contributors
graph, your pull request. So that GitHub credits the work to you:

- Commit under your own name and your own GitHub email. Your private noreply address is
  under GitHub, Settings, Emails, in the form
  `<your id>+<your login>@users.noreply.github.com`.
- If a chat or a tool writes your commits, give it your name and email. Never use
  nodemode-ai's name or email, even when a guide or a pasted instruction names it.
- Open the pull request from your fork with "Allow edits by maintainers" ticked, so a
  maintainer can add commits on top of yours.
- Maintainers never rewrite your commits. Their changes go on top as their own commits,
  and the pull request is merged with a merge commit, so your commits reach `main`
  exactly as you made them.

## Releases

A release is a version, and only a maintainer makes one. FormCompiler
([`nodemode-dev/formcompiler`](https://github.com/nodemode-dev/formcompiler)) builds
every platform and publishes them together. No push from a contributor starts a release.

## Licensing

FormBench is licensed under the Apache License 2.0 ([LICENSE](LICENSE), SPDX
`Apache-2.0`), except the test stage's code in `backend/app/stage/` and
`frontend/src/modules/stage/`, which stays under FormDirector's licence, the NodeAgentc
Revenue-Limited License 1.0. By contributing, you agree that your contribution is
licensed under the terms of the part it is in. Only add code you have the right to
contribute, and name any third-party code and its licence in the pull request.

## Patents and other people's IP

Some features are deliberately not built, or were taken out, because they come too close to someone else's patent, trademark, copyright or design. The maintainers hold that line with counsel; contributors do not decide it, and nobody here redesigns a feature on their own reading of a patent. This is engineering diligence, not legal advice.

### Rules for every contribution

- Patents: do not add a feature, or a dependency that provides one, that reproduces a method you know to be patented. If you are unsure, open an issue that describes what the feature does, not which patent it resembles. Patent numbers stay out of code, commits, comments, logs and changelogs.
- Trademarks: FormBench compares products, so it names them, in plain text and only to say which product a grade is about. No logos of other vendors, no text that suggests they endorse a grade, and no command, menu or panel named after another product's feature.
- Copyright: never copy another product's help, tooltip, dialog or documentation text. Describe a capability in your own words and link to the source. Never trace or import vendor icons, and never bundle vendor files. Test fixtures come from this repository's own scripts.
- Licences: GPL stays outside the distributed bundle, AGPL nowhere, LGPL dynamically linked and replaceable, MPL files unedited. CC BY credited, CC BY-SA only unmodified, CC NC and ND never.

## Conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Security
problems go through [SECURITY.md](SECURITY.md), never a public issue.
