"""Inicia o servidor nativo do Patrus Portal Operacional no Windows ou Linux."""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def main() -> int:
    portable_node = ROOT / "runtime" / ("node.exe" if os.name == "nt" else "node")
    node = str(portable_node) if portable_node.is_file() else shutil.which("node")
    if not node:
        print("Node.js não encontrado. Configure Node.js 24 LTS ou coloque a versão portátil em runtime/node.exe.")
        return 1
    print("Patrus Portal Operacional — servidor nativo\n", flush=True)
    server = ROOT / "scripts" / "server.mjs"
    if not server.is_file():
        print(f"Inicializador não encontrado em {server}.", file=sys.stderr)
        return 1
    try:
        process = subprocess.Popen([node, str(server), *sys.argv[1:]], cwd=ROOT)
    except OSError as error:
        print(f"Não foi possível iniciar o Node.js: {error}", file=sys.stderr)
        return 1
    try:
        return process.wait()
    except KeyboardInterrupt:
        print("\nEncerrando o portal. Os dados permanecem gravados.")
        try:
            process.wait(timeout=135)
        except subprocess.TimeoutExpired:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], capture_output=True, check=False)
            else:
                process.terminate()
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
