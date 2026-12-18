@echo off
cd /d "%~dp0"
call venv\Scripts\activate.bat
if "%FB_HOST%"=="" set FB_HOST=%FR_HOST%
if "%FB_HOST%"=="" set FB_HOST=127.0.0.1
if "%FB_PORT%"=="" set FB_PORT=%FR_PORT%
if "%FB_PORT%"=="" set FB_PORT=8280
uvicorn app.main:app --reload --host %FB_HOST% --port %FB_PORT%
