import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from uuid import uuid4

import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, InvalidHashError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings
from django.core.cache import cache
from django.db import connection, transaction, DatabaseError
from django.http import HttpResponseForbidden, HttpResponse, JsonResponse
from django.middleware.csrf import rotate_token
from django.shortcuts import redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST, require_http_methods

from .forms import Login, Registration, PasswordChange

HASHER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1)
DUMMY_HASH = HASHER.hash(secrets.token_urlsafe(24))
COOKIE = "patrus_django_session"
ROLES = {"VIEWER":"Visualizador", "OPERATOR":"Operador", "CHECKER":"Conferente",
         "DISTRIBUTION":"Distribuição", "SCHEDULER":"Agendamento", "SUPERVISOR":"Supervisor"}


def rows(cur):
    keys = [column.name for column in cur.description]
    return [dict(zip(keys, values)) for values in cur.fetchall()]


def limited(key, limit):
    if cache.add(key, 1, timeout=900):
        return False
    return cache.incr(key) > limit


def audit(cur, actor, branch, action, module, record=None):
    cur.execute('INSERT INTO audit_logs(id,"userId","branchId",action,module,"recordId") VALUES(%s,%s,%s,%s,%s,%s)',
                [uuid4(), actor, branch, action, module, str(record) if record else None])


def session_key(request):
    return hashlib.sha256(request.COOKIES.get(COOKIE, "").encode()).hexdigest()


def actor_for(cur, request, lock=False):
    cur.execute('''SELECT u.id,u.name,u.role,u.permissions,u."branchId",b.code branch_code,b.name branch_name FROM sessions s
        JOIN users u ON u.id=s."userId" JOIN branches b ON b.id=u."branchId"
        WHERE s.id=%s AND s."expiresAt">now() AND u.active AND NOT u."pendingApproval"
        AND NOT u."mustChangePassword" AND b.active''' + (" FOR UPDATE OF u" if lock else ""),
                [session_key(request)])
    return next(iter(rows(cur)), None)


def is_admin(actor):
    if not actor:
        return False
    if actor["role"] == "SUPERADMIN":
        return True
    permissions = actor["permissions"]
    if isinstance(permissions, str):
        permissions = json.loads(permissions)
    return actor["role"] == "ADMIN" and permissions.get("users:users", True) and permissions.get("users:view", True)


def may_view_stock(actor):
    role = actor["role"]
    if role in ("MONITOR", "SUPERADMIN"):
        return role == "SUPERADMIN"
    permissions = actor["permissions"] or {}
    if isinstance(permissions, str):
        permissions = json.loads(permissions)
    if permissions.get("pallets:view") is False:
        return False
    override = permissions.get("stock:view")
    if isinstance(override, bool):
        return override
    return role in {"ADMIN", "SUPERVISOR", "OPERATOR", "CHECKER", "VIEWER"}


@require_GET
@never_cache
def stock(request):
    with connection.cursor() as cur:
        actor = actor_for(cur, request)
        if not actor:
            return redirect("login")
        if not may_view_stock(actor):
            return HttpResponseForbidden()
        cur.execute("""SELECT p.code, p.name, p.unit, s.location, s.quantity
            FROM pallet_stock_locations s JOIN pallet_types p ON p.id=s."palletTypeId"
            WHERE s."branchId"=%s ORDER BY p.code, s.location""", [actor["branchId"]])
        balances = rows(cur)
    return render(request, "portal.html", {"title":"Estoque de paletes", "stock_page":True, "balances":balances,
                  "account_name":actor["name"],"branch_code":actor["branch_code"],"branch_name":actor["branch_name"]})


@require_GET
def health(request):
    try:
        with connection.cursor() as cur:
            cur.execute("SELECT 1")
    except DatabaseError:
        return JsonResponse({"status":"unavailable"}, status=503)
    return JsonResponse({"status":"ok", "database":"connected"})


@never_cache
@require_http_methods(["GET", "POST"])
def register(request):
    form = Registration(request.POST if request.method == "POST" else None)
    if request.method == "POST" and limited("register:" + request.META["REMOTE_ADDR"], 8):
        return HttpResponse("Aguarde antes de tentar novamente.", status=429)
    if form.is_valid():
        data = form.cleaned_data
        email = data["email"].lower()
        with connection.cursor() as cur:
            cur.execute("SELECT value FROM system_settings WHERE key='domains'")
            row = cur.fetchone()
            domains = json.loads(row[0]) if row and isinstance(row[0], str) else row[0] if row else None
            if not isinstance(domains, list):
                domains = os.getenv("ALLOWED_EMAIL_DOMAINS", "patrus.com.br").split(",")
            cur.execute("SELECT id FROM branches WHERE code=%s AND active", [data["branch"].upper()])
            branch = cur.fetchone()
            if email.split("@")[-1] not in [d.strip().lower() for d in domains]:
                form.add_error("email", "Use um domínio corporativo autorizado.")
            elif not branch:
                form.add_error("branch", "Confira o código da filial.")
            else:
                cur.execute('''INSERT INTO users(id,name,email,username,registration,position,department,"branchId",
                    role,"passwordHash","pendingApproval","mustChangePassword",active,"updatedAt")
                    VALUES(%s,%s,%s,%s,%s,%s,%s,%s,'VIEWER',%s,true,false,false,now()) ON CONFLICT DO NOTHING''',
                    [uuid4(), data["name"], email, email.split("@")[0], data["registration"],
                     data["position"], data["department"], branch[0], HASHER.hash(data["password"])])
                return redirect("/entrar/?solicitado=1")
    return render(request, "portal.html", {"title":"Solicitar acesso", "form":form,
                                           "action":"Enviar solicitação", "registration":True})


def check_code(encrypted, previous, code):
    raw = base64.b64decode(encrypted)
    key = hashlib.sha256(settings.SECRET_KEY.encode()).digest()
    secret = AESGCM(key).decrypt(raw[:12], raw[12:], None).decode()
    otp = pyotp.TOTP(secret)
    step = int(time.time()) // 30
    for candidate in (step, step-1, step+1):
        if (previous is None or candidate > previous) and hmac.compare_digest(otp.at(candidate*30), code):
            return candidate
    return None


@never_cache
@require_http_methods(["GET", "POST"])
def login(request, change_password=False):
    form_class = PasswordChange if change_password else Login
    form = form_class(request.POST if request.method == "POST" else None)
    if form.is_valid():
        data = form.cleaned_data
        identifier = data["username"].lower()
        account_limit = "login:" + hashlib.sha256(identifier.encode()).hexdigest()
        if limited("login-ip:" + request.META["REMOTE_ADDR"], 100) or limited(account_limit, 8):
            return HttpResponse("Aguarde antes de tentar novamente.", status=429)
        with transaction.atomic(), connection.cursor() as cur:
            cur.execute('''SELECT u.id,u.active,u."pendingApproval",u."passwordHash",u."mustChangePassword",
                u."mfaSecret",u."mfaLastStep",u."branchId",b.active AS branch_active,
                u."temporaryExpiresAt">now() AS temporary_valid FROM users u
                JOIN branches b ON b.id=u."branchId" WHERE username=%s OR u.email=%s FOR UPDATE OF u''',
                [identifier, identifier])
            user = next(iter(rows(cur)), {})
            try:
                valid = HASHER.verify(user.get("passwordHash", DUMMY_HASH), data["password"])
            except (VerificationError, InvalidHashError):
                valid = False
            if valid and user and user["active"] and user["branch_active"] and not user["pendingApproval"] and (
                not user["mustChangePassword"] or user["temporary_valid"]
            ):
                if user["mustChangePassword"] and not change_password:
                    return redirect("password")
                secret = user["mfaSecret"]
                step = check_code(secret, user["mfaLastStep"], data["code"]) if secret else None
                if not secret or step is not None:
                    if secret:
                        cur.execute('UPDATE users SET "mfaLastStep"=%s WHERE id=%s', [step,user["id"]])
                    if change_password:
                        cur.execute('''UPDATE users SET "passwordHash"=%s,"mustChangePassword"=false,
                            "temporaryExpiresAt"=null,"updatedAt"=now() WHERE id=%s''',
                            [HASHER.hash(data["new_password"]),user["id"]])
                        cur.execute('DELETE FROM sessions WHERE "userId"=%s', [user["id"]])
                        audit(cur,user["id"],user["branchId"],"PASSWORD_CHANGE","auth",user["id"])
                        cache.delete(account_limit)
                        return redirect("login")
                    token = secrets.token_urlsafe(32)
                    hours = int(os.getenv("SESSION_HOURS", "8"))
                    cur.execute("DELETE FROM sessions WHERE id=%s", [session_key(request)])
                    cur.execute('''INSERT INTO sessions(id,"userId",csrf,"branchId","expiresAt")
                        VALUES(%s,%s,%s,%s,now()+%s*interval '1 hour')''',
                        [hashlib.sha256(token.encode()).hexdigest(), user["id"], secrets.token_urlsafe(32), user["branchId"], hours])
                    audit(cur,user["id"],user["branchId"],"LOGIN","auth",user["id"])
                    rotate_token(request)
                    cache.delete(account_limit)
                    response = redirect("home")
                    response.set_cookie(COOKIE, token, max_age=hours*3600, httponly=True, samesite="Strict",
                                        secure=request.is_secure())
                    return response
            audit(cur,user.get("id"),user.get("branchId"),"LOGIN_FAILED","auth")
            form.add_error(None, "Credenciais inválidas, conta indisponível ou troca de senha necessária.")
    return render(request, "portal.html", {"title":"Alterar senha" if change_password else "Acesse sua conta",
                  "form":form, "action":"Salvar nova senha" if change_password else "Entrar",
                  "notice":"Solicitação recebida. Aguarde a aprovação da filial." if request.GET.get("solicitado") else ""})


@require_POST
def logout(request):
    with connection.cursor() as cur:
        cur.execute("DELETE FROM sessions WHERE id=%s", [session_key(request)])
    response = redirect("login")
    response.delete_cookie(COOKIE)
    return response


@require_GET
@never_cache
def documents(request):
    from django.utils import timezone
    from datetime import timedelta
    day = timezone.localdate()
    conditions = ["branch_id=%s", "NOT delivered", "NOT missing", "NOT historical_only"]
    filters = {
        "open": ("TRUE", []), "overdue": ("left(due,10)::date < %s", [day]),
        "today": ("left(due,10)::date = %s", [day]),
        "tomorrow": ("left(due,10)::date = %s", [day + timedelta(days=1)]),
        "cte": ("type='CT-e'", []), "rps": ("type='RPS'", []), "undated": ("due IS NULL", []),
    }
    with connection.cursor() as cur:
        actor = actor_for(cur, request)
        if not actor:
            return redirect("login")
        if not may_view_dashboard(actor):
            return HttpResponseForbidden()
        key = request.GET.get("filter", "open")
        try:
            where, values = filters[key]
            page = int(request.GET.get("page", "1"))
            if not 1 <= page <= 1000000:
                raise ValueError
        except (KeyError, ValueError):
            return HttpResponse("Filtro ou página inválida.", status=400)
        conditions.append(where)
        params = [actor["branchId"], *values]
        for key, column in (("trip","trip"), ("status","coalesce(nullif(status,''),'Sem status')"),
                            ("branch","coalesce(nullif(branch,''),'Sem filial')")):
            if request.GET.get(key):
                conditions.append(column + "=%s")
                params.append(request.GET[key])
        cur.execute("SELECT number, series, type, trip, status, due, volumes FROM ssa_document_facts WHERE "
                    + " AND ".join(conditions) + " ORDER BY due NULLS LAST,number,id LIMIT 51 OFFSET %s",
                    [*params,(page-1)*50])
        records = rows(cur)
    query = request.GET.copy()
    query.pop("page", None)
    return render(request,"portal.html",{"title":"Documentos em aberto","documents_page":True,
        "records":records[:50],"previous":page-1,"next":page+1 if len(records)>50 else None,
        "query":query.urlencode(),"branch_code":actor["branch_code"],"branch_name":actor["branch_name"],
        "account_name":actor["name"],"show_stock":may_view_stock(actor)})


def may_view_dashboard(actor):
    permissions = actor["permissions"] or {}
    if isinstance(permissions, str):
        permissions = json.loads(permissions)
    return actor["branch_code"] == "SSA" and (actor["role"] == "SUPERADMIN" or (
        actor["role"] in {*ROLES,"ADMIN"} and permissions.get("operational:view") is not False))


@require_GET
@never_cache
def home(request):
    with connection.cursor() as cur:
        actor = actor_for(cur, request)
        if not actor:
            return redirect("login")
        admin = is_admin(actor)
        dashboard = None
        if may_view_dashboard(actor):
            from .dashboard import overview
            dashboard = overview(cur, actor["branchId"])
        pending = []
        if admin:
            cur.execute('''SELECT u.id,u.name,u.email,u.registration,u.position,u.department,b.code AS branch
                FROM users u JOIN branches b ON b.id=u."branchId" WHERE u."pendingApproval" AND b.active
                AND (%s OR u."branchId"=%s) ORDER BY u."createdAt",u.id''', [actor["role"]=="SUPERADMIN",actor["branchId"]])
            pending = rows(cur)
    return render(request, "portal.html", {"title":"Dashboard operacional" if dashboard else "Minha conta",
                  "account_name":actor["name"],"dashboard":dashboard,"branch_code":actor["branch_code"],"branch_name":actor["branch_name"],
                  "requests":pending, "roles":ROLES.items(), "admin":admin, "show_stock":may_view_stock(actor)})


@require_POST
@transaction.atomic
def approve(request, account):
    with connection.cursor() as cur:
        actor = actor_for(cur, request, lock=True)
        role = request.POST.get("role")
        if not is_admin(actor) or role not in ROLES:
            return HttpResponseForbidden()
        cur.execute('''UPDATE users u SET active=true,"pendingApproval"=false,role=%s,version=u.version+1,"updatedAt"=now()
            FROM branches b WHERE u.id=%s AND b.id=u."branchId" AND b.active AND u."pendingApproval" AND NOT u.active
            AND u.role='VIEWER' AND (%s OR u."branchId"=%s) RETURNING u."branchId"''',
            [role,account,actor["role"]=="SUPERADMIN",actor["branchId"]])
        approved = cur.fetchone()
        if not approved:
            return HttpResponse("Solicitação indisponível.",status=409)
        cur.execute('INSERT INTO user_branches("userId","branchId") VALUES(%s,%s) ON CONFLICT DO NOTHING', [account,approved[0]])
        audit(cur,actor["id"],approved[0],"APPROVE","users",account)
    return redirect("home")
