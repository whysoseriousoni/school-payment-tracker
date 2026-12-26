@echo off
REM Back up the database of the Docker app now
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\deploy.ps1" -Action backup
