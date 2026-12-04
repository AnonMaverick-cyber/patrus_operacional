"""Inicia o portal Django da intranet."""
import errno
import argparse
import os
import shutil
import socket
import subprocess
import sys
from ipaddress import IPv4Address, IPv4Network
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PRIVATE = tuple(map(IPv4Network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))


def lan_host():
    configured = os.getenv("APP_HOST", "auto")
    if configured != "auto":
        ip = IPv4Address(configured)
        if ip.is_loopback or any(ip in network for network in PRIVATE):
            return str(ip)
        raise ValueError("APP_HOST deve indicar o IPv4 interno deste computador.")
    try:
        addresses = socket.gethostbyname_ex(socket.gethostname())[2]
    except socket.gaierror:
        addresses = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as route:
        try:
            route.connect(("192.0.2.1", 9))
            addresses.insert(0, route.getsockname()[0])
        except OSError:
            pass
    for address in addresses:
        if any(IPv4Address(address) in network for network in PRIVATE):
            return address
    raise ValueError("Nenhum IP de intranet disponível. Confira a rede e APP_HOST.")


def prepare_database(settings):
    from django.db import connection, OperationalError

    try:
        connection.ensure_connection()
        return
    except OperationalError:
        db = settings.DATABASES["default"]
        if os.getenv("DATABASE_MODE") != "embedded" or db["HOST"] not in ("localhost", "127.0.0.1"):
            raise
    data = ROOT / ".local/postgres"
    if not (data / "PG_VERSION").is_file():
        raise ValueError("Configure DATABASE_URL para uma base do portal ou restaure a base local.")
    folders = [ROOT / "runtime/postgres/bin"]
    if os.getenv("PG_BIN"):
        folders.insert(0, Path(os.environ["PG_BIN"]))
    search = os.pathsep.join([*(str(folder) for folder in folders), os.environ.get("PATH", "")])
    ctl = shutil.which("pg_ctl", path=search)
    if not ctl:
        raise ValueError("Configure PG_BIN com o diretório de binários do PostgreSQL.")
    status = subprocess.run([ctl, "status", "-D", str(data)], stdout=subprocess.DEVNULL)
    if status.returncode == 3:
        subprocess.run([ctl, "start", "-w", "-D", str(data), "-l", str(data.parent / "portal-postgres.log"),
                        "-o", f"-p {int(db['PORT'])} -h 127.0.0.1"], check=True)
    connection.ensure_connection()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inicializar", action="store_true", help="preparar banco vazio e criar o primeiro administrador")
    args = parser.parse_args()
    from dotenv import load_dotenv
    from django.conf import settings
    from django.core.wsgi import get_wsgi_application
    from django.db import connection, DatabaseError
    from waitress import create_server

    load_dotenv(ROOT / ".env")
    if any(not os.getenv(key) or "SUBSTITUA_" in os.environ[key]
           for key in ("SESSION_SECRET", "DATABASE_URL")):
        sys.exit("Configure DATABASE_URL e SESSION_SECRET no .env da instalação. "
                 "Consulte docs/IMPLANTACAO.md para preparar uma cópia nova.")
    port = int(os.getenv("APP_PORT", "3000"))
    if not 1 <= port <= 65535:
        raise ValueError("APP_PORT deve estar entre 1 e 65535.")
    if os.getenv("TLS_CERT_PATH") or os.getenv("TLS_KEY_PATH"):
        raise ValueError("Esta configuração exige HTTPS. Configure um proxy TLS antes de iniciar o Django.")
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "portal_django.settings")
    app = get_wsgi_application()
    try:
        prepare_database(settings)
        if args.inicializar:
            from django.core.exceptions import ValidationError
            from portal_django.bootstrap import initialize
            try:
                password = initialize(input("Nome do administrador: "), input("E-mail corporativo: "))
            except ValidationError as exc:
                sys.exit(" ".join(exc.messages))
            print(f"Senha temporária do administrador (válida por 24 horas): {password}")
            return
        with connection.cursor() as cur:
            cur.execute('SELECT "pendingApproval" FROM users LIMIT 0')
    except DatabaseError as exc:
        sys.exit("Banco indisponível ou esquema desatualizado. Confira DATABASE_URL, "
                 "o serviço PostgreSQL e a restauração da base do portal. "
                 f"Diagnóstico: {type(exc).__name__}.")
    finally:
        connection.close()
    host = lan_host()
    settings.ALLOWED_HOSTS = [*settings.ALLOWED_HOSTS, host]
    for candidate in range(port, min(port + 31, 65536)):
        try:
            server = create_server(app, host=host, port=candidate)
            break
        except OSError as exc:
            if exc.errno != errno.EADDRINUSE and getattr(exc, "winerror", None) not in (10013, 10048):
                raise
    else:
        raise ValueError("Nenhuma porta disponível. Confira APP_PORT.")
    print(f"Portal Django da intranet: http://{host}:{server.effective_port}", flush=True)
    try:
        server.run()
    finally:
        server.close()


if __name__ == "__main__":
    try:
        main()
    except ImportError as exc:
        sys.exit(f"{exc}. Prepare o interpretador com: python -m pip install -r requirements-portal.txt")
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(f"Falha ao iniciar o portal: {exc}")
