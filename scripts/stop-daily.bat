@echo off
taskkill /IM geekgeekrun.exe /T /F >nul 2>&1
timeout /t 3 /nobreak >nul
for %%I in ("%~dp0..") do set "GGR_ROOT=%%~fI"
set "GGR_APP=%GGR_ROOT%\packages\ui\dist\win-unpacked"
set "ELECTRON_RUN_AS_NODE=1"
set "GGR_SQLITE_MODULE=%GGR_APP%\resources\app.asar\node_modules\better-sqlite3"
if not exist "%USERPROFILE%\.geekgeekrun\logs" mkdir "%USERPROFILE%\.geekgeekrun\logs"
"%GGR_APP%\geekgeekrun.exe" "%GGR_ROOT%\packages\geek-auto-start-chat-with-boss\ego-daily-report.mjs" >> "%USERPROFILE%\.geekgeekrun\logs\daily-report.log" 2>&1
set "ELECTRON_RUN_AS_NODE="
set "GGR_SQLITE_MODULE="
