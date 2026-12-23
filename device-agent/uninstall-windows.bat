@echo off
schtasks /End /TN "JCA Device Agent" >nul 2>nul
schtasks /Delete /TN "JCA Device Agent" /F
echo The JCA Device Agent was removed.
pause
