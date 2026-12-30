@echo off
cd /d "%~dp0"

if "%1"=="cli" goto cli
if "%1"=="mcp" goto mcp
if "%1"=="migrate" goto migrate
if "%1"=="desktop" if "%2"=="build" goto desktopbuild

if exist backend (
  start "FormBench engine" cmd /k "cd backend && boot_backend.bat"
)
if exist frontend (
  start "FormBench window" cmd /k "cd frontend && boot_frontend.bat"
)
goto end

:cli
shift
cd backend
venv\Scripts\python -m app.cli %1 %2 %3 %4 %5 %6 %7 %8 %9
goto end

:mcp
cd backend
venv\Scripts\python -m app.mcp_stdio %2
goto end

:migrate
cd backend
venv\Scripts\python -m app.cli migrate
goto end

:desktopbuild
call build_app.bat %3 %4 %5 %6 %7 %8 %9
goto end

:end
