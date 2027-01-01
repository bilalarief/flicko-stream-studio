@echo off
setlocal
cd /d "%~dp0"
set "LAN_PORT=5182"
echo Building Layercast for your local network...
call npm.cmd run build
if errorlevel 1 goto failed
node scripts/phone-demo.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not start the phone demo. See the message above.
pause
exit /b 1
