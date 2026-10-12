@echo off
cd /d "%~dp0"
call venv\Scripts\activate.bat
if "%FR_HOST%"=="" set FR_HOST=127.0.0.1
if "%FR_PORT%"=="" set FR_PORT=8280
uvicorn app.main:app --reload --host %FR_HOST% --port %FR_PORT%
