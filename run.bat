@echo off
REM Production start on Windows: https://localhost:8443  (first run installs everything).
cd /d "%~dp0"
python scripts\setup.py --build || goto :error
.school\Scripts\python.exe backend\run.py
if not errorlevel 1 exit /b 0
:error
pause
exit /b 1
