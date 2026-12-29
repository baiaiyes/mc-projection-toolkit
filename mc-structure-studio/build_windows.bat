@echo off
setlocal
cd /d "%~dp0"
python -m PyInstaller --noconfirm --clean --onefile --windowed --name MCStructureStudio --icon "app\web\assets\app.ico" --add-data "app\web;app\web" run.py
if errorlevel 1 exit /b 1
echo Built dist\MCStructureStudio.exe
