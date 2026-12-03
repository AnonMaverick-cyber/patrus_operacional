import os
import re
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
SECRET_KEY = os.environ["SESSION_SECRET"]
ROOT_URLCONF = "portal_django.urls"
ALLOWED_HOSTS = ["127.0.0.1", "localhost", "[::1]"]
LANGUAGE_CODE = "pt-br"
TIME_ZONE = "America/Bahia"
USE_TZ = True
MIDDLEWARE = ["django.middleware.security.SecurityMiddleware", "django.middleware.csrf.CsrfViewMiddleware",
              "django.middleware.clickjacking.XFrameOptionsMiddleware"]
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates",
              "DIRS": [ROOT / "portal_django" / "templates"], "APP_DIRS": False}]
db = urlsplit(os.environ["DATABASE_URL"])
params = parse_qs(db.query)
schema = params.pop("schema", ["public"])[0]
if db.scheme not in ("postgres", "postgresql") or not re.fullmatch("[a-z][a-z0-9_]*", schema):
    raise ValueError("Configuração PostgreSQL inválida.")
DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql", "NAME": unquote(db.path[1:]),
    "USER": unquote(db.username or ""), "PASSWORD": unquote(db.password or ""),
    "HOST": db.hostname, "PORT": db.port or 5432,
    "OPTIONS": {**{k: v[0] for k, v in params.items() if k.startswith("ssl")},
                "options": f"-c search_path={schema}"},
}}
