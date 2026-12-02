@echo off
setlocal EnableExtensions
title Aurora Image Studio - Uninstall
set "DEST=%LOCALAPPDATA%\Programs\Aurora"

echo.
echo   Removing Aurora Image Studio ...
echo.

taskkill /f /im Aurora.exe >nul 2>nul
timeout /t 1 >nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$desk=[Environment]::GetFolderPath('Desktop'); $menu=[Environment]::GetFolderPath('Programs');" ^
  "Get-ChildItem (Join-Path $desk 'Aurora*.lnk') -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue;" ^
  "Get-ChildItem (Join-Path $menu 'Aurora*.lnk') -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue;" ^
  "Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Aurora' -Recurse -Force -ErrorAction SilentlyContinue"

timeout /t 2 >nul
rmdir /s /q "%DEST%" 2>nul
if exist "%DEST%" (
  echo   Some files are still in use. Close Aurora and run this again.
) else (
  echo   Uninstalled.
)
timeout /t 3 >nul
exit /b 0
