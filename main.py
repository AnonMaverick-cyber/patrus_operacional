"""Inicia o portal, a API e o PostgreSQL pelo botão Executar do PyCharm."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def console_options() -> dict:
    if os.name != "nt":
        return {}
    # Give Node and its native descendants a hidden console to inherit. Keep
    # prompts and logs on PyCharm's streams even when the IDE has no console.
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = subprocess.SW_HIDE
    return dict(creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=startup,
                stdin=sys.stdin, stdout=sys.stdout, stderr=sys.stderr)


def node_runtime() -> Path:
    executable = "node.exe" if os.name == "nt" else "node"
    candidates = [ROOT / "runtime" / executable]
    system = shutil.which("node")
    if system:
        candidates.append(Path(system))
    if os.name == "nt":
        candidates.append(Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "nodejs" / executable)
    for candidate in candidates:
        if candidate.is_file():
            flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            version = subprocess.check_output([str(candidate), "--version"], text=True, creationflags=flags).strip()
            if int(version.lstrip("v").split(".")[0]) >= 24:
                return candidate.resolve()
    raise RuntimeError("Instale o Node.js 24 LTS ou use o runtime portátil do projeto.")


def prepare(node: Path) -> None:
    modules = ROOT / "node_modules"
    prisma = modules / "prisma/build/index.js"
    typescript = modules / "typescript/bin/tsc"
    vite = modules / "vite/bin/vite.js"

    def run(label: str, *args: str | Path, cwd: Path = ROOT) -> None:
        if label:
            print(label, flush=True)
        subprocess.run([str(node), *map(str, args)], cwd=cwd, check=True, **console_options())

    installed = modules / ".package-lock.json"
    lock = ROOT / "package-lock.json"
    required = [prisma, typescript, vite, modules / "embedded-postgres/package.json",
                modules / "pg/package.json", modules / "dotenv/package.json"]
    needs_install = any(not path.is_file() for path in required)
    if installed.exists() and lock.stat().st_mtime > installed.stat().st_mtime + 1:
        needs_install = True
    if needs_install:
        folders = [node.parent]
        npm = shutil.which("npm")
        if npm:
            folders.append(Path(npm).resolve().parent)
        if os.name == "nt":
            folders.append(Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "nodejs")
        cli = next((f / rel for f in folders for rel in
                    ("node_modules/npm/bin/npm-cli.js", "../lib/node_modules/npm/bin/npm-cli.js", "npm-cli.js")
                    if (f / rel).is_file()), None)
        if cli is None:
            raise RuntimeError("A instalação das dependências requer o npm que acompanha o Node.js 24 LTS.")
        # Preserve the audited lockfile, including security overrides, on updates too.
        run("Instalando dependências do portal…", cli, "ci", "--include=dev", "--no-audit", "--no-fund")

    run("", ROOT / "scripts/setup.mjs")
    schema = ROOT / "apps/api/prisma/schema.prisma"
    generated = modules / ".prisma/client/schema.prisma"
    regenerate = needs_install or not generated.exists() or schema.stat().st_mtime > generated.stat().st_mtime
    if regenerate:
        run("Preparando cliente do banco…", prisma, "generate", cwd=ROOT / "apps/api")

    for app, output in [("api", "dist/main.js"), ("web", "dist/index.html")]:
        folder = ROOT / "apps" / app
        target = folder / output
        sources = [folder / "tsconfig.json", folder / "package.json", lock, *folder.joinpath("src").rglob("*")]
        if app == "web":
            sources.extend([folder / "index.html", folder / "vite.config.ts", *folder.joinpath("public").rglob("*")])
        if not (regenerate or not target.exists() or
                any(p.is_file() and p.stat().st_mtime > target.stat().st_mtime for p in sources)):
            continue
        run(f"Compilando {app}…", typescript, "-p", folder / "tsconfig.json", "--noEmitOnError")
        if app == "web":
            run("Gerando a interface…", vite, "build", "--configLoader", "runner", cwd=folder)


def collector_settings(node: Path) -> dict:
    query = "const { APISUL_ENABLED, APISUL_TI_AUTHORIZED, APISUL_PYTHON_EXECUTABLE } = process.env; console.log(JSON.stringify({ APISUL_ENABLED, APISUL_TI_AUTHORIZED, APISUL_PYTHON_EXECUTABLE }))"
    output = subprocess.check_output([str(node), "--env-file-if-exists=.env", "-e", query], cwd=ROOT)
    return json.loads(output)


def prepare_collector(settings: dict) -> None:
    configured = settings.get("APISUL_PYTHON_EXECUTABLE")
    bundled = ROOT / "runtime/python/python.exe"
    if configured:
        python = (ROOT / configured).resolve()
        if not python.is_relative_to(ROOT) or not python.is_file():
            raise RuntimeError("Confira APISUL_PYTHON_EXECUTABLE no .env.")
    elif os.name == "nt" and bundled.is_file():
        python = bundled
    else:
        python = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        if not python.is_file():
            subprocess.run([sys.executable, "-m", "venv", str(ROOT / ".venv")], check=True)
    env = dict(os.environ, PLAYWRIGHT_BROWSERS_PATH=str(ROOT / ".local/apisul-browser"))
    requirements = ROOT / "scripts/requirements-apisul.txt"
    check = """from importlib.metadata import version
from pathlib import Path
import sys
for line in Path(sys.argv[1]).read_text().splitlines():
    if line.strip() and not line.startswith('#'):
        package, expected = line.strip().split('==')
        if version(package) != expected:
            sys.exit(1)
"""
    if subprocess.run([python, "-c", check, requirements], stderr=subprocess.DEVNULL).returncode:
        subprocess.run([python, "-m", "pip", "install", "-r", requirements], check=True)
    probe = [python, "-c", "from playwright.sync_api import sync_playwright\nwith sync_playwright() as p: p.chromium.launch().close()"]
    if subprocess.run(probe, env=env, stderr=subprocess.DEVNULL).returncode:
        subprocess.run([python, "-m", "playwright", "install", "chromium"], env=env, check=True)
        subprocess.run(probe, env=env, check=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Inicia o portal e prepara seus componentes.")
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--compactar", action="store_true", help="gera a cópia portátil com o banco parado")
    actions.add_argument("--preparar-coletor", action="store_true", help="instala e verifica o coletor Apisul")
    actions.add_argument("--preparar-servidor", action="store_true", help="prepara o servidor e encerra")
    args, server_args = parser.parse_known_args()
    try:
        node = node_runtime()
        os.environ["PATH"] = str(node.parent) + os.pathsep + os.environ.get("PATH", "")
        if args.compactar:
            return subprocess.run([node, ROOT / "scripts/portable-archive.mjs"], cwd=ROOT).returncode
        if args.preparar_coletor:
            prepare_collector(collector_settings(node))
            return 0
        prepare(node)
        if args.preparar_servidor:
            return 0
        settings = collector_settings(node)
        if settings.get("APISUL_ENABLED") == "true" and settings.get("APISUL_TI_AUTHORIZED") == "true":
            prepare_collector(settings)
        print("Iniciando o portal…", flush=True)
        env = dict(os.environ, PATRUS_LAUNCHER_PID=str(os.getpid()))
        process = subprocess.Popen([str(node), str(ROOT / "scripts/server.mjs"), "--prepared", *server_args],
                                   cwd=ROOT, env=env, **console_options())
        try:
            return process.wait()
        except KeyboardInterrupt:
            return 0
    except KeyboardInterrupt:
        return 0
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f"Falha ao iniciar o portal: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
