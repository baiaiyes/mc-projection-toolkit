@echo off
setlocal
set LM_EXTRACT_ONLY=1
chcp 65001 >nul
set "LM_NODE=%~dp0runtime\node.exe"
if not exist "%LM_NODE%" set "LM_NODE=node"
cd /d "%~dp0"
set "LM_OUTPUT=%~dp0..\导出"
"%LM_NODE%" "%~dp0convert.mjs" "%~f1" "%~2"
pause
