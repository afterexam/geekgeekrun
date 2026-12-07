@echo off
schtasks /Create /TN "GeekGeekRun Daily Start" /TR "\"%~dp0start-daily.bat\"" /SC DAILY /ST 09:53 /F
schtasks /Create /TN "GeekGeekRun Daily Stop" /TR "\"%~dp0stop-daily.bat\"" /SC DAILY /ST 10:58 /F
