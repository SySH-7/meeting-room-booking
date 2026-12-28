@echo off
setlocal EnableExtensions DisableDelayedExpansion
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
set "result=%ERRORLEVEL%"
if not "%result%"=="0" (
    echo Startup failed. See the error above and README.md.
    pause
)
exit /b %result%
