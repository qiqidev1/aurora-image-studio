@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 18+ and run this file again.
  pause
  exit /b 1
)
start "" "http://127.0.0.1:8765/"
node "%~dp0serve.mjs" 8765
pause
