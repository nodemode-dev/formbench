@echo off
setlocal
cd /d "%~dp0"

where cargo >nul 2>nul || (echo [formbench] Rust is required: https://rustup.rs & exit /b 1)
where npm >nul 2>nul || (echo [formbench] Node 20.19 or newer is required & exit /b 1)
if not exist backend\venv\Scripts\python.exe call formbench_oc_install.bat || exit /b 1

echo [formbench] the window, with no base path, into frontend\dist-desktop
pushd frontend
if not exist node_modules call npm ci || exit /b 1
set FB_WINDOW_BASE=/
set FB_WINDOW_OUT=dist-desktop
call npm run build || exit /b 1
set FB_WINDOW_BASE=
set FB_WINDOW_OUT=
popd

echo [formbench] the engine, frozen with PyInstaller
backend\venv\Scripts\python -m pip install --quiet -r backend\requirements_desktop.txt || exit /b 1
for /f "tokens=2" %%t in ('rustc -vV ^| findstr /b "host:"') do set TRIPLE=%%t
if not exist src-tauri\binaries mkdir src-tauri\binaries
if not exist build\pyinstaller mkdir build\pyinstaller
pushd backend
set PYTHONPATH=.
venv\Scripts\pyinstaller --noconfirm --clean --onefile --log-level WARN --name formbench-engine --paths . --collect-submodules app --collect-submodules uvicorn --collect-data webauthn --add-data "%CD%\..\THIRD-PARTY-NOTICES.txt;." --add-data "%CD%\app\stage\family_engines.json;app\stage" --add-data "%CD%\app\stage\guide.js;app\stage" --add-data "%CD%\..\.claude\skills\formbench-test\SKILL.md;agent-skill" --collect-all winpty --distpath ..\build\pyinstaller\dist --workpath ..\build\pyinstaller\work --specpath ..\build\pyinstaller desktop_engine.py || exit /b 1
popd
copy /y build\pyinstaller\dist\formbench-engine.exe src-tauri\binaries\formbench-engine-%TRIPLE%.exe >nul || exit /b 1

if not exist src-tauri\icons\icon.png (
  pushd src-tauri
  call npx --yes @tauri-apps/cli@2.12.3 icon ..\assets\formbench_icon.png || exit /b 1
  popd
)

echo [formbench] the desktop app
pushd src-tauri
set EXTRA=
for %%a in (%*) do if /i not "%%~a"=="--no-install" call set EXTRA=%%EXTRA%% %%a
call npx --yes @tauri-apps/cli@2.12.3 build --bundles msi,nsis %EXTRA% || exit /b 1
popd
echo [formbench] built into %CD%\src-tauri\target\release\bundle
