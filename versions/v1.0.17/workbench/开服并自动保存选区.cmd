@echo off
setlocal
chcp 65001 >nul
set "LM_NODE=C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe"
if not exist "%LM_NODE%" set "LM_NODE=node"
cd /d "%~dp0"
"%LM_NODE%" "%~dp0capture.mjs"
pause
