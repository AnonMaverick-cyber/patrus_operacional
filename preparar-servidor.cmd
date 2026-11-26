@echo off
chcp 65001 >nul
cd /d "%~dp0"
call npm.cmd install
if errorlevel 1 goto :fail
call npm.cmd run prepare:server
if errorlevel 1 goto :fail
echo Projeto preparado. Configure .env e execute iniciar-servidor.cmd.
pause
exit /b 0
:fail
echo Nao foi possivel preparar o projeto. Consulte o erro acima.
pause
exit /b 1
