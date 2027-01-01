# HASHOUT_LOG · android · FormBench

Living log of all comment content, explainers and rationale for the Android app. Source files stay comment-free; everything they would have said lives here.

Current build version: v0.17.1
Last updated: 2026-12-31 · 0.17.1, the version only; 2026-12-31 · 0.17.0, the start screen; 2026-12-30 · 0.16.0, the first Android app

---

## The start screen · v0.17.0 (MainActivity.kt startScreen, start, onPageFinished; values/strings.xml) {#start-screen}

- Android's own splash ends when the activity draws, and the engine takes longer than that, so the screen was black until the page came. The view with the icon and the bar covers that time and is taken away when the page has finished loading.
- It is an ordinary view and not a page, because the WebView is only made once the engine has an address.
- The bar runs to 92 percent in 6 seconds and stops there. It does not know how far the engine is.
- The Kotlin was compiled against AOSP 15's classes and the real AndroidX ones. It was not run on a device.

## The Android app · v0.16.0 (app/, ../setup/build_android, ../setup/android_wheels.py, ../setup/notices_android.py, ../backend/formbench_android.py) {#android-app}

- The project follows FormCel 0.52's (nodemode-dev/formcel, `android/`): the same Chaquopy, Gradle plugin, Kotlin and SDK levels, so formcompiler builds both the same way. Left out because FormBench has no use for them: `SecretKey.kt` (no provider keys), `EngineProvider.kt`, `Termux.kt`, and the VIEW and SEND filters.
- `Phone` is handed to Python. Chaquopy lets Python call its methods by name, so `backend/app/engine/stage_phone.py` needs no Android import and its tests use a plain object.
- `FLAG_ACTIVITY_LAUNCH_ADJACENT` asks for the other half of a split screen. Android ignores it when FormBench is not in split screen, and the app opens in front.
- `<queries>` names the launcher intent. That is enough for `getPackageInfo` and `getLaunchIntentForPackage`, without `QUERY_ALL_PACKAGES`.
- `Files.inside` lets the save sheet read only below `FormBench/exports`. A page asks for a path; anything outside that folder is refused, so a script in the page cannot have the database written out.
- A file that went to the save sheet is deleted from `exports` afterwards, whether it was saved or not.
- The port is the first free one of 47280 to 47299, as on the desktop: the address is where the WebView keeps the theme and the folded sidebar.
- The window key and the bridge reach only the engine's own origin: the start script is limited to it, and `Bridge.save` checks the page's address again.
- `formbench_dist` and `formbench_data` are folders without an `__init__.py`. Chaquopy's importer writes such folders and the files beside them to the disk at start, which is why the engine can read them by path. `app` is a package, so `extractPackages` names it.
- Checked on 2026-12-30 without an Android SDK: the Kotlin compiled against AOSP 15's classes and the real AndroidX and Chaquopy ones; Gradle read the project; Chaquopy installed the packages and packed the engine, with an empty stand-in for pydantic-core; the engine's Android start ran on Linux with a stand-in for the phone; and every page was looked at in Chrome at 390, 800 and 1280 px. Not done: the APK itself, and a device.
