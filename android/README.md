# FormBench for Android

FormBench on Android tablets, Samsung DeX, Chromebooks and phones. It is the same window and the same engine as the desktop app, with the same grades inside.

## How it works

| Part | What it is |
| --- | --- |
| Engine | `backend/app/` unchanged, run inside the app by Chaquopy (Python 3.13). `backend/formbench_android.py` starts it on `127.0.0.1`, in a thread of the app's own process. |
| Window | `frontend/dist-desktop`, served by the engine and shown in an Android WebView. |
| Window key | The engine hands its key to the app, which gives it only to pages from the engine's own address (a document-start script limited to that origin), as the desktop shell does. |
| Shell | `app/src/main/java/ai/nodemode/formbench/`: `MainActivity` (the WebView, picking and saving files), `Engine` (starts Python once per process), `Phone` (which Form apps are installed, and opening them) and `Files`. |
| Packages | `backend/requirements_android.txt`. `setup/android_wheels.py` builds pydantic-core; the rest are pure Python or come from Chaquopy's repository. |

Its data is in the app's private storage (`files/FormBench`), and Android's backup is off.

## Testing an app

On Android every Form app is an app of its own, so none can be shown inside FormBench. Start on the Stage opens the installed app beside FormBench: in split screen or a window of its own where the device allows that, otherwise in front, and you switch between the two. The guided checks stay in FormBench with their steps, what to expect and the place to record what you saw. The ring around a control, which the desktop Stage draws in the other app, is not there.

FormBench reads which Form apps are installed, and their versions, from Android's app list (`<queries>` for apps with a launcher icon, not the permission for all packages).

Saved files (a benchmark, a table as CSV) go through Android's own save sheet.

## What stays on the desktop

- The agent dock and the MCP server: they start programs, which Android does not allow an app to do.
- Reviewing benchmarks: the reviewer's SSH key and `ssh-keygen` are on a computer.
- Passkeys: they belong to the web build's sign-in.

## Build

```bash
setup/build_android 0.16.0
```

It needs Java 17, the Android SDK (`ANDROID_SDK_ROOT`), Node 22, Python 3.13 as `python3.13` and Rust with the `aarch64-linux-android` target; it installs NDK 28.2 unless `NDK_HOME` names one. The result is `release-dist/formbench-<version>-android-arm64.apk`, signed with the family's release key when `FORMAI_ANDROID_KEYSTORE` (a path), `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS` and `FORMAI_ANDROID_KEY_PASSWORD` are set, and with Android's debug key otherwise.

## Requirements

Android 14 (API 34) or newer on 64-bit Arm (`arm64-v8a`), and an Android System WebView recent enough to run start-of-document scripts.
