@echo off
setlocal
chcp 65001 >nul
set "LM_NODE=%~dp0runtime\node.exe"
if not exist "%LM_NODE%" set "LM_NODE=node"
cd /d "%~dp0"
set "LM_OUTPUT=%~dp0..\导出"
if "%~1"=="" (
 echo Drag a BDS log or mcstructure file onto this launcher.
 pause
 exit /b 1
)
"%LM_NODE%" "%~dp0convert.mjs" "%~f1" "%~2"
if errorlevel 1 goto done
start "" "%LM_OUTPUT%"
:done
pause
