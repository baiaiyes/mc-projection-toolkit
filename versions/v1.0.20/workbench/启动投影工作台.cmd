@echo off
setlocal
cd /d "%~dp0"
"runtime\node.exe" server.mjs
if errorlevel 1 pause
