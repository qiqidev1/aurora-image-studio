@echo off
setlocal EnableExtensions
title Aurora Image Studio - Setup
set "ROOT=%~dp0"
set "DEST=%LOCALAPPDATA%\Programs\Aurora"

echo.
echo   Aurora Image Studio 2.40  -  Free offline photo editor
echo   ------------------------------------------------
echo   Installing to: %DEST%
echo.

if exist "%DEST%" rmdir /s /q "%DEST%" 2>nul
mkdir "%DEST%" 2>nul

powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '%ROOT%payload.zip' -DestinationPath '%DEST%' -Force"
if errorlevel 1 goto fail

copy /y "%ROOT%uninstall.cmd" "%DEST%\uninstall.cmd" >nul 2>nul

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=New-Object -ComObject WScript.Shell;" ^
  "$exe=Join-Path $env:LOCALAPPDATA 'Programs\Aurora\Aurora.exe';" ^
  "$desk=[Environment]::GetFolderPath('Desktop');" ^
  "$lnk=$s.CreateShortcut((Join-Path $desk 'Aurora.lnk')); $lnk.TargetPath=$exe; $lnk.WorkingDirectory=(Split-Path $exe); $lnk.IconLocation=$exe+',0'; $lnk.Description='Aurora Image Studio'; $lnk.Save();" ^
  "$menu=[Environment]::GetFolderPath('Programs');" ^
  "$lnk2=$s.CreateShortcut((Join-Path $menu 'Aurora.lnk')); $lnk2.TargetPath=$exe; $lnk2.WorkingDirectory=(Split-Path $exe); $lnk2.IconLocation=$exe+',0'; $lnk2.Save();" ^
  "$k='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Aurora'; New-Item -Path $k -Force | Out-Null;" ^
  "Set-ItemProperty $k DisplayName 'Aurora Image Studio';" ^
  "Set-ItemProperty $k DisplayVersion '2.40.0';" ^
  "Set-ItemProperty $k Publisher 'ArcDream';" ^
  "Set-ItemProperty $k DisplayIcon $exe;" ^
  "Set-ItemProperty $k InstallLocation (Split-Path $exe);" ^
  "Set-ItemProperty $k UninstallString ('cmd.exe /c \"' + (Join-Path (Split-Path $exe) 'uninstall.cmd') + '\"');" ^
  "Set-ItemProperty $k NoModify 1 -Type DWord; Set-ItemProperty $k NoRepair 1 -Type DWord"

echo   Creating shortcuts ... done
echo   Starting Aurora ...
start "" "%DEST%\Aurora.exe"
echo.
echo   Installed. You can uninstall from Settings - Apps, or run:
echo   %DEST%\uninstall.cmd
echo.
timeout /t 4 >nul
exit /b 0

:fail
echo.
echo   Install failed: could not extract payload.zip
echo.
pause
exit /b 1
