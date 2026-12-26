@echo off
REM Copy the database backups out of the Docker volume into .\host-backups
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\deploy.ps1" -Action backup
