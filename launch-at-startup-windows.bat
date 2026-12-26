@echo off
REM Run once: the app and its update agent then start each time you log in to Windows (Docker).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\deploy.ps1" -Action install
pause
