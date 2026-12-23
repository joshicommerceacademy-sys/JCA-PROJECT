@echo off
rem Installs the JCA Device Agent on this Windows exam computer: starts at every sign-in, no window.
rem 1) Install Node.js (LTS) first.  2) Copy agent.config.json.example to agent.config.json and fill it in.
where node >nul 2>nul
if errorlevel 1 ( echo Node.js is not installed. Install Node.js LTS from nodejs.org and run this again. & pause & exit /b 1 )
if not exist "%~dp0agent.config.json" ( echo Create agent.config.json first ^(copy agent.config.json.example and fill in the key and site address^). & pause & exit /b 1 )
schtasks /Create /TN "JCA Device Agent" /TR "wscript.exe \"%~dp0run-hidden.vbs\"" /SC ONLOGON /RL LIMITED /F
if errorlevel 1 ( echo Could not create the start-up task. Right-click this file and choose Run as administrator. & pause & exit /b 1 )
schtasks /Run /TN "JCA Device Agent" >nul 2>nul
echo Done. The agent is running now and will start at every sign-in.
pause
