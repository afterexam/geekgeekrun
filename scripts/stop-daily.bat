@echo off
taskkill /IM geekgeekrun.exe /T /F >nul 2>&1
timeout /t 3 /nobreak >nul
node "%~dp0..\packages\geek-auto-start-chat-with-boss\ego-daily-report.mjs" >> "%USERPROFILE%\.geekgeekrun\logs\daily-report.log" 2>&1
