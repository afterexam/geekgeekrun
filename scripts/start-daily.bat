@echo off
cd /d "%~dp0.."
node "packages\geek-auto-start-chat-with-boss\ego-run-baseline.mjs"
cd /d "%~dp0..\packages\ui\dist\win-unpacked"
start "" /B "%~dp0..\packages\ui\dist\win-unpacked\geekgeekrun.exe" --mode=geekAutoStartWithBoss
