@echo off
setlocal
cd /d "%~dp0"
set "COLETOR_PY=runtime\python\python.exe"
if exist "%COLETOR_PY%" goto instalar
set "COLETOR_PY=.venv\Scripts\python.exe"
if exist "%COLETOR_PY%" goto instalar
where py >nul 2>nul
if errorlevel 1 (
  python -m venv .venv
) else (
  py -3 -m venv .venv
)
if errorlevel 1 goto falha
:instalar
set "PLAYWRIGHT_BROWSERS_PATH=%CD%\.local\apisul-browser"
"%COLETOR_PY%" -c "from importlib.metadata import version; from pathlib import Path; import sys; sys.exit(any(version(pkg)!=ver for pkg,ver in (s.strip().split('==') for s in Path('scripts/requirements-apisul.txt').read_text().splitlines() if s.strip() and not s.startswith('#'))))" 2>nul
if not errorlevel 1 goto navegador
"%COLETOR_PY%" -m pip install -r scripts\requirements-apisul.txt
if errorlevel 1 goto falha
:navegador
call :testar
if not errorlevel 1 goto pronto
"%COLETOR_PY%" -m playwright install chromium
if errorlevel 1 goto falha
call :testar
if errorlevel 1 goto falha
:pronto
echo Coletor preparado. Com autorizacao da TI, configure APISUL_ENABLED=true e APISUL_TI_AUTHORIZED=true no .env e reinicie o portal.
exit /b 0
:falha
echo Falha ao preparar o coletor. Confira o Python, o acesso aos downloads e a mensagem acima.
exit /b 1
:testar
"%COLETOR_PY%" -c "from playwright.sync_api import sync_playwright; p=sync_playwright().start(); b=p.chromium.launch(); b.close(); p.stop()"
exit /b %errorlevel%