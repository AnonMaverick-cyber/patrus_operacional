from datetime import timedelta

from django.utils import timezone


def overview(cur, branch):
    day = timezone.localdate()
    cur.execute("""SELECT count(*), count(*) FILTER (WHERE left(due,10)::date < %s),
        count(*) FILTER (WHERE left(due,10)::date = %s), count(*) FILTER (WHERE left(due,10)::date = %s),
        coalesce(sum(volumes),0), count(*) FILTER (WHERE type='CT-e'),
        count(*) FILTER (WHERE type='RPS'), count(*) FILTER (WHERE due IS NULL)
        FROM ssa_document_facts WHERE branch_id=%s AND NOT delivered AND NOT missing AND NOT historical_only""",
        [day,day,day+timedelta(days=1),branch])
    total, late, today, tomorrow, volumes, cte, rps, undated = cur.fetchone()
    cur.execute("""SELECT coalesce(nullif(status,''),'Sem status'),count(*) FROM ssa_document_facts
        WHERE branch_id=%s AND NOT delivered AND NOT missing AND NOT historical_only
        GROUP BY 1 ORDER BY 2 DESC,1""", [branch])
    statuses = cur.fetchall()
    cur.execute("""SELECT coalesce(nullif(branch,''),'Sem filial'),count(*) FROM ssa_document_facts
        WHERE branch_id=%s AND NOT delivered AND NOT missing AND NOT historical_only
        GROUP BY 1 ORDER BY 2 DESC,1""", [branch])
    branches = cur.fetchall()
    cur.execute("""SELECT trip,count(*),sum(volumes) FROM ssa_document_facts WHERE branch_id=%s
        AND NOT delivered AND NOT missing AND NOT historical_only AND nullif(trip,'') IS NOT NULL
        GROUP BY trip ORDER BY count(*) DESC,trip LIMIT 20""", [branch])
    trips = cur.fetchall()
    cur.execute("""SELECT d.name, CASE WHEN u.trip IS NOT NULL THEN 'Ocupada'
        WHEN r.id IS NOT NULL THEN 'Reservada' WHEN d.status='available' THEN 'Disponível'
        WHEN d.status='blocked' THEN 'Bloqueada' WHEN d.status='maintenance' THEN 'Manutenção'
        ELSE 'Carregamento' END, u.trip, u.confirmed, u.expected
        FROM ssa_docks d LEFT JOIN ssa_unloading u ON u.dock_id=d.id AND u.status<>'released'
        LEFT JOIN ssa_dock_reservations r ON r.dock_id=d.id AND r.ended_at IS NULL
        WHERE d.branch_id=%s ORDER BY d.name""", [branch])
    docks = cur.fetchall()
    cur.execute("""SELECT (window_start AT TIME ZONE 'America/Bahia')::date,count(*)
        FROM ssa_appointments WHERE branch_id=%s AND status='confirmed'
        AND window_end>=now() GROUP BY 1 ORDER BY 1 LIMIT 7""", [branch])
    agenda = cur.fetchall()
    cur.execute("""SELECT max(reference_at) FROM data_import_batches
        WHERE branch_id=%s AND status='PUBLISHED' AND mode<>'historical'""", [branch])
    return {"reference":cur.fetchone()[0], "statuses":statuses,"branches":branches,"trips":trips,"docks":docks,"agenda":agenda,
            "metrics":[("overdue","Documentos vencidos",late,"critical"),("today","Vencem hoje",today,"warning"),
                       ("tomorrow","Vencem amanhã",tomorrow,"info"),("open","Documentos em aberto",total,"neutral")],
            "secondary":[("open","Volumes",volumes),("cte","CT-es",cte),("rps","RPS",rps),("undated","Sem prazo",undated)]}
