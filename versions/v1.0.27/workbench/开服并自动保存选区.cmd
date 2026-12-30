@echo off
setlocal
chcp 65001 >nul
set "LM_NODE=%~dp0runtime\node.exe"
if not exist "%LM_NODE%" set "LM_NODE=node"
cd /d "%~dp0"
"%LM_NODE%" "%~dp0capture.mjs"
pause
