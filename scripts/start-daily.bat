@echo off
for %%I in ("%~dp0..") do set "GGR_ROOT=%%~fI"
set "GGR_APP=%GGR_ROOT%\packages\ui\dist\win-unpacked"
set "ELECTRON_RUN_AS_NODE=1"
set "GGR_SQLITE_MODULE=%GGR_APP%\resources\app.asar\node_modules\better-sqlite3"
"%GGR_APP%\geekgeekrun.exe" "%GGR_ROOT%\packages\geek-auto-start-chat-with-boss\ego-run-baseline.mjs"
set "ELECTRON_RUN_AS_NODE="
set "GGR_SQLITE_MODULE="
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%GGR_APP%\geekgeekrun.exe' -ArgumentList '--mode=geekAutoStartWithBoss' -WorkingDirectory '%GGR_APP%'"
