# Android

FormBench runs on Android 14 or newer (64-bit Arm): tablets, Samsung DeX, Chromebooks and phones. The app has the same window, the same engine and the same grades as the desktop app. How it is put together and built is in [`android/README.md`](../../android/README.md).

## What works

- Every page: the board, the dashboards, the rankings, the comparisons, reports and polls.
- Testing an app: pick what to test, record an outcome, a note, a suggestion and a picture per check, finish, look at what would be sent, and submit it to formai.tools or save the file.
- Linking a GitHub account, in Your settings.
- New grades from formai.tools.
- Tables as CSV and benchmark files, through Android's save sheet.

## How a test differs

On Android every Form app is an app of its own. Start on the Stage opens it beside FormBench, in split screen or a window of its own where the device allows that, otherwise in front. The steps of each check stay in FormBench. The Stage cannot draw its ring around a control in the other app, and the benchmark says it ran on Android.

FormBench finds the installed Form apps and their versions by their package names: `ai.nodemode.<app>`, except FormDAM (`ai.nodemode.dam`), FormEncoder (`dev.formai.formencoder`) and FormPortal (`studio.formai.portal`). They are in `backend/app/engine/stage_phone.py`.

## What it does not have

| | Why |
| --- | --- |
| The agent dock and the MCP server | they start other programs, which Android does not allow an app to do |
| Reviewing benchmarks | the reviewer signs with an SSH key and `ssh-keygen` on a computer |
| Passkeys | they belong to the web build's sign-in |
