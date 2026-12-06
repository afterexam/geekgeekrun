@echo off
cd /d "%~dp0.."
node "packages\geek-auto-start-chat-with-boss\ego-run-baseline.mjs"
cd /d "%~dp0..\packages\ui\dist\win-unpacked"
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '%~dp0..\packages\ui\dist\win-unpacked\geekgeekrun.exe' -ArgumentList '--mode=geekAutoStartWithBoss' -WorkingDirectory '%~dp0..\packages\ui\dist\win-unpacked'"
