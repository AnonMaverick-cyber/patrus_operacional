@echo off
setlocal
cd /d "%~dp0"
runtime\node.exe scripts/portable-archive.mjs
if errorlevel 1 pause
