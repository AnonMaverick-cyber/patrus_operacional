import json
from uuid import uuid4

from django.db import connection, transaction
from django.http import HttpResponse, HttpResponseForbidden
from django.shortcuts import redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods

from .views import actor_for, may_view_dashboard, may_view_stock, rows

STATES = {"available":"Disponível", "blocked":"Bloqueada", "maintenance":"Manutenção", "loading":"Carregamento"}


def may_manage(actor):
    if actor["role"] == "SUPERADMIN":
        return True
    permissions = actor["permissions"] or {}
    if isinstance(permissions, str):
        permissions = json.loads(permissions)
    return (permissions.get("operational:create", actor["role"] != "VIEWER") is True
            and permissions.get("operational:approve", actor["role"] in ("ADMIN","SUPERVISOR")) is True)


def change(cur, actor, dock, data):
    branch = actor["branchId"]
    action = data.get("action")
    status = data.get("status", "available")
    note = data.get("note","").strip()
    name = data.get("name","").strip()
    trip = data.get("trip","").strip()
    if action == "reserve":
        if not 1 <= len(trip) <= 160:
            return HttpResponse("Informe a viagem.",status=400)
        cur.execute("SELECT pg_advisory_xact_lock(hashtext(%s),hashtext(%s))",[str(branch),trip])
    if dock:
        cur.execute("SELECT status FROM ssa_docks WHERE branch_id=%s AND id=%s FOR UPDATE", [branch,dock])
        record = cur.fetchone()
        if not record:
            return HttpResponse("Doca não encontrada.",status=404)
        cur.execute("""SELECT EXISTS(SELECT FROM ssa_unloading WHERE dock_id=%s AND status<>'released'),
            EXISTS(SELECT FROM ssa_dock_reservations WHERE dock_id=%s AND ended_at IS NULL)""",[dock,dock])
        busy, reserved = cur.fetchone()
    if action in ("create","update"):
        if status not in STATES:
            return HttpResponse("Situação inválida.",status=400)
        if action == "create" and not dock and 1 <= len(name) <= 80:
            cur.execute("""INSERT INTO ssa_docks(branch_id,name,status) VALUES(%s,%s,%s)
                ON CONFLICT DO NOTHING RETURNING id""",[branch,name,status])
            inserted = cur.fetchone()
            if not inserted:
                return HttpResponse("Doca já cadastrada.",status=409)
            dock = inserted[0]
        elif action == "update" and dock:
            if busy or reserved or record[0] != data.get("previous"):
                return HttpResponse("Doca ocupada, reservada ou alterada. Atualize a página.",status=409)
            cur.execute("UPDATE ssa_docks SET status=%s WHERE id=%s",[status,dock])
        else:
            return HttpResponse("Informe uma doca válida.",status=400)
        kind, trip = "dock", None
        detail = {"id":str(dock),"status":status}
        if action == "create":
            detail["name"] = name
    elif dock and action in ("reserve","cancel") and 5 <= len(note) <= 1000:
        if action == "reserve":
            if busy or reserved or record[0] != "available":
                return HttpResponse("Doca indisponível.",status=409)
            cur.execute("""SELECT EXISTS(SELECT FROM logistics_documents WHERE branch_id=%s AND active
                AND trim(data->>'BB')=%s), (SELECT status FROM ssa_unloading WHERE branch_id=%s AND trip=%s)""",
                [branch,trip,branch,trip])
            known, stage = cur.fetchone()
            if (not known and not stage) or stage not in (None,"arrived"):
                return HttpResponse("Viagem inexistente ou já atribuída.",status=409)
            cur.execute("""INSERT INTO ssa_dock_reservations(branch_id,dock_id,trip,note,user_id)
                VALUES(%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING id""",[branch,dock,trip,note,actor["id"]])
            changed = cur.fetchone()
            kind = "dock_reserved"
        else:
            cur.execute("""UPDATE ssa_dock_reservations SET ended_at=clock_timestamp(),end_reason=%s
                WHERE branch_id=%s AND dock_id=%s AND id::text=%s AND ended_at IS NULL RETURNING id,trip""",
                [note,branch,dock,data.get("reservation","")])
            changed = cur.fetchone()
            kind = "dock_reservation_cancelled"
            if changed:
                trip = changed[1]
        if not changed:
            return HttpResponse("A reserva mudou. Atualize a página.",status=409)
        detail = {"id":str(changed[0]),"note":note,"dockId":str(dock),"trip":trip}
    else:
        return HttpResponse("Confira a operação e a justificativa (5 a 1000 caracteres).",status=400)
    payload = json.dumps(detail)
    cur.execute("INSERT INTO ssa_events(branch_id,user_id,kind,trip,detail) VALUES(%s,%s,%s,%s,%s::jsonb)",
                [branch,actor["id"],kind,trip,payload])
    cur.execute("""INSERT INTO audit_logs(id,"branchId","userId",action,module,"recordId",after)
        VALUES(%s,%s,%s,%s,'torre-ssa',%s,%s::jsonb)""",[uuid4(),branch,actor["id"],kind,trip or str(dock),payload])
    return redirect("docks")


@never_cache
@require_http_methods(["GET","POST"])
@transaction.atomic
def docks(request, dock=None):
    with connection.cursor() as cur:
        actor = actor_for(cur, request, lock=request.method=="POST")
        if not actor:
            return redirect("login")
        if not may_view_dashboard(actor):
            return HttpResponseForbidden()
        manage = may_manage(actor)
        if request.method == "POST":
            return change(cur, actor, dock, request.POST) if manage else HttpResponseForbidden()
        cur.execute("""SELECT d.id,d.name,d.status,u.trip,r.id AS reservation,r.trip AS reserved_trip
            FROM ssa_docks d LEFT JOIN ssa_unloading u ON u.dock_id=d.id AND u.status<>'released'
            LEFT JOIN ssa_dock_reservations r ON r.dock_id=d.id AND r.ended_at IS NULL
            WHERE d.branch_id=%s ORDER BY d.name""",[actor["branchId"]])
        items = rows(cur)
        for item in items:
            item["label"] = STATES[item["status"]]
    return render(request,"portal.html",{"title":"Gestão de docas","docks_page":True,"items":items,
        "states":STATES,"manage":manage,"account_name":actor["name"],"branch_code":actor["branch_code"],
        "branch_name":actor["branch_name"],"show_stock":may_view_stock(actor)})
