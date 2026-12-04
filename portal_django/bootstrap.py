"""Prepara uma instalação nova em um schema PostgreSQL vazio."""
import hashlib
import os
import secrets
from uuid import uuid4

from django.conf import settings
from django.core.validators import validate_email
from django.db import connection, transaction

from .views import HASHER, audit


def initialize(name, email):
    name, email = name.strip(), email.strip().lower()
    validate_email(email)
    domains = os.getenv("ALLOWED_EMAIL_DOMAINS", "patrus.com.br").lower().split(",")
    if len(name) < 3 or email.split("@")[1] not in {item.strip() for item in domains}:
        raise ValueError("Informe um nome completo e um e-mail corporativo autorizado.")
    files = sorted((settings.ROOT / "apps/api/prisma/migrations").glob("*/migration.sql"))
    if not files:
        raise ValueError("Os arquivos SQL do portal estão ausentes.")
    password = secrets.token_urlsafe(24)
    branch, account = uuid4(), uuid4()
    with transaction.atomic(), connection.cursor() as cur:
        cur.execute("SELECT pg_advisory_xact_lock(hashtext('patrus-migrations'),hashtext(current_schema()))")
        cur.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema=current_schema()")
        if cur.fetchone()[0]:
            raise ValueError("A instalação inicial requer um schema vazio. Para a base existente, execute python main.py.")
        cur.execute("""CREATE TABLE _prisma_migrations (
            id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL,
            finished_at timestamptz, migration_name varchar(255) NOT NULL, logs text,
            rolled_back_at timestamptz, started_at timestamptz DEFAULT now() NOT NULL,
            applied_steps_count integer DEFAULT 0 NOT NULL)""")
        for file in files:
            raw = file.read_bytes()
            script = raw.decode("utf-8-sig").strip()
            if script.startswith("BEGIN;") and script.endswith("COMMIT;"):
                script = script[len("BEGIN;"):-len("COMMIT;")]
            cur.execute(script)
            cur.execute("""INSERT INTO _prisma_migrations
                (id,checksum,finished_at,migration_name,applied_steps_count)
                VALUES (%s,%s,now(),%s,1)""",
                [str(uuid4()), hashlib.sha256(raw).hexdigest(), file.parent.name])
        cur.execute("INSERT INTO branches(id,code,name,city) VALUES(%s,%s,%s,%s)",
                    [branch, os.getenv("DEFAULT_BRANCH_CODE", "SSA"), os.getenv("DEFAULT_BRANCH_NAME", "Salvador"), "Salvador"])
        cur.execute("""INSERT INTO users(id,name,email,username,"branchId",role,"passwordHash",
            "mustChangePassword","temporaryExpiresAt","updatedAt")
            VALUES(%s,%s,%s,%s,%s,'SUPERADMIN',%s,true,now()+interval '24 hours',now())""",
            [account,name,email,email.split("@")[0],branch,HASHER.hash(password)])
        audit(cur, account, branch, "BOOTSTRAP", "users", account)
    return password
