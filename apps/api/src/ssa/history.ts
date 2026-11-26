import {Prisma} from '@prisma/client';
import {BadRequestException} from '@nestjs/common';
import {db} from '../db';
import {Actor} from '../access';
import {z} from 'zod';
import {parse} from '../validation';
import {bahiaDay,checkedDay,facts,paging} from './deadlines';

/** A snapshot is only captured for the current operational day; never backfilled. */
export async function captureSnapshot(branch:string,payload:Record<string,any>){
 const day=bahiaDay();
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${branch}),hashtext(${'ssa-snapshot:'+day}))`;
  const inserted=await tx.$executeRaw`INSERT INTO ssa_daily_snapshots(branch_id,day,payload)
    VALUES(${branch}::uuid,${day}::date,${JSON.stringify({...payload,detailCoverage:true})}::jsonb) ON CONFLICT DO NOTHING`;
  if(!inserted)return {day,created:false};
  await tx.$executeRaw`CREATE TEMP TABLE ssa_capture_records(branch_id uuid,day date,kind text,record_id text,data jsonb) ON COMMIT DROP`;
  await tx.$executeRaw(Prisma.sql`${facts(branch,day,7)} INSERT INTO ssa_capture_records(branch_id,day,kind,record_id,data)
   SELECT ${branch}::uuid,${day}::date,'documents',id::text,
    jsonb_build_object('number',number,'type',type,'status',status,'localStatus',"localStatus",'branch',branch,'trip',trip,
     'due',selected_due,'bucket',bucket,'volumes',volumes,'weight',weight,'priority',priority,'physical',physical,
     'occurrence',occurrence,'treatment',treatment,'referenceAt',reference_at,'missing',missing,'days',days,'scheduled',scheduled,'scheduling',scheduling,
     'changed',data->>'W' IS DISTINCT FROM data->>'X' AND nullif(data->>'X','') IS NOT NULL)
   FROM facts WHERE NOT historical_only`);
  await tx.$executeRaw`INSERT INTO ssa_capture_records(branch_id,day,kind,record_id,data)
   SELECT branch_id,${day}::date,'yard',trip,jsonb_build_object('trip',trip,'status',status,'expected',expected,'confirmed',confirmed,
     'arrivedAt',arrived_at,'startedAt',started_at,'finishedAt',finished_at,'releasedAt',released_at,'dockId',dock_id)
   FROM ssa_unloading WHERE branch_id=${branch}::uuid`;
  await tx.$executeRaw`INSERT INTO ssa_capture_records(branch_id,day,kind,record_id,data)
   SELECT branch_id,${day}::date,'yard','base:'||(data->>'trip'),jsonb_build_object('trip',data->>'trip','status',min(data->>'status'),
    'expected',sum((data->>'volumes')::int),'documents',count(*),'priority',min(data->>'priority'),'source','Base logística — presença física não confirmada')
   FROM ssa_capture_records r WHERE branch_id=${branch}::uuid AND day=${day}::date AND kind='documents'
    AND data->>'bucket'<>'delivered' AND data->>'missing'<>'true' AND nullif(data->>'trip','') IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM ssa_unloading u WHERE u.branch_id=r.branch_id AND u.trip=r.data->>'trip')
   GROUP BY branch_id,data->>'trip'`;
  await tx.$executeRaw`INSERT INTO ssa_capture_records(branch_id,day,kind,record_id,data)
   SELECT a.branch_id,${day}::date,'appointments',a.id::text,jsonb_build_object('status',status,'windowStart',window_start,'windowEnd',window_end,
    'documents',(SELECT jsonb_agg(document_id) FROM ssa_appointment_documents WHERE appointment_id=a.id))
   FROM ssa_appointments a WHERE a.branch_id=${branch}::uuid`;
  await tx.$executeRaw`INSERT INTO ssa_capture_records(branch_id,day,kind,record_id,data)
   SELECT branch_id,${day}::date,'treatments',id::text,jsonb_build_object('documentId',document_id,'status',status,'note',note,
    'nextAction',next_action,'dueAt',due_at,'createdAt',created_at,'assigneeId',assignee_id)
   FROM ssa_treatments WHERE branch_id=${branch}::uuid`;
  await tx.$executeRaw`CREATE TEMP TABLE ssa_capture_packed ON COMMIT DROP AS
   SELECT r.*,payload,ssa_digest(payload) digest FROM ssa_capture_records r
   CROSS JOIN LATERAL (SELECT CASE WHEN kind='documents' THEN data-'days'-'bucket'-'referenceAt' ELSE data END payload) packed`;
  await tx.$executeRaw`INSERT INTO ssa_content(digest,payload) SELECT p.digest,p.payload FROM ssa_capture_packed p
   LEFT JOIN ssa_content c ON c.digest=p.digest WHERE c.digest IS NULL ORDER BY p.digest ON CONFLICT DO NOTHING`;
  await tx.$executeRaw`INSERT INTO ssa_snapshot_members(branch_id,day,kind,record_id,digest,days,bucket,reference_at)
   SELECT branch_id,day,kind,record_id,digest,(data->>'days')::int,data->>'bucket',data->>'referenceAt' FROM ssa_capture_packed`;
  // Use the persisted document population for the principal totals, so their
  // drill-down always matches even if an import committed while building the dashboard.
  const [counts]=await tx.$queryRaw<any[]>`SELECT count(*)::int open,
   count(*) FILTER(WHERE data->>'type'='CT-e')::int cte,count(*) FILTER(WHERE data->>'type'='RPS')::int rps,
   count(*) FILTER(WHERE data->>'bucket'='overdue')::int overdue,count(*) FILTER(WHERE data->>'bucket'='d0')::int today,
   count(*) FILTER(WHERE data->>'bucket'='d1')::int tomorrow,count(*) FILTER(WHERE (data->>'days')::int BETWEEN 1 AND 3)::int next3,
   count(*) FILTER(WHERE (data->>'days')::int BETWEEN 1 AND 7)::int next7,count(*) FILTER(WHERE data->>'bucket'='none')::int "noDeadline",
   count(*) FILTER(WHERE data->>'changed'='true')::int changed,count(*) FILTER(WHERE nullif(data->>'occurrence','') IS NOT NULL)::int occurrence,
   count(*) FILTER(WHERE data->>'scheduling'='true' AND data->>'scheduled' IS NULL)::int scheduling,count(*) FILTER(WHERE data->>'missing'='true')::int missing,
   coalesce(sum((data->>'volumes')::int),0)::int volumes
   FROM ssa_snapshot_records WHERE branch_id=${branch}::uuid AND day=${day}::date AND kind='documents' AND data->>'bucket'<>'delivered'`;
  const metrics=(payload.metrics||[]).map((m:any)=>Object.hasOwn(counts,m.key)?{...m,value:counts[m.key]}:m);
  await tx.$executeRaw`UPDATE ssa_daily_snapshots SET payload=jsonb_set(payload,'{metrics}',${JSON.stringify(metrics)}::jsonb) WHERE branch_id=${branch}::uuid AND day=${day}::date`;
  const summary=['RESUMO OPERACIONAL — SSA · RETRATO PRESERVADO',day,'','PRAZOS',counts.open+' documentos em aberto · '+counts.volumes+' volumes',counts.overdue+' vencidos · '+counts.today+' venciam no dia · '+counts.tomorrow+' venciam no dia seguinte','','Consulte as abas para as viagens, descargas, agendamentos e tratamentos efetivamente capturados.'].join('\n');
  await tx.$executeRaw`UPDATE ssa_daily_snapshots SET payload=jsonb_set(payload,'{summary}',to_jsonb(${summary}::text)) WHERE branch_id=${branch}::uuid AND day=${day}::date`;
  return {day,created:true};
 },{isolationLevel:'RepeatableRead',timeout:120000});
}
export async function snapshotRecords(a:Actor,q:any){
 const day=checkedDay(q.day),kind=String(q.kind||'documents'),{page,pageSize}=paging(q);
 if(!['documents','yard','appointments','treatments'].includes(kind))throw new BadRequestException('Tipo de histórico inválido.');
 const supported=['open','overdue','today','tomorrow','noDeadline','critical'];
 if(q.filter&&!supported.includes(q.filter))throw new BadRequestException('Filtro histórico inválido.');
 const scope=Prisma.sql`branch_id=${a.branchId}::uuid AND day=${day}::date AND kind=${kind}
  AND (${!q.filter||q.filter==='critical'} OR data->>'bucket'=${({overdue:'overdue',today:'d0',tomorrow:'d1',noDeadline:'none'} as Record<string,string>)[q.filter]||''}
    OR (${q.filter==='open'} AND data->>'bucket'<>'delivered'))
  AND (${q.filter!=='critical'} OR data->>'priority' IN ('P0','P1'))`;
 const [items,[count],[coverage]]=await Promise.all([
  db.$queryRaw<any[]>(Prisma.sql`SELECT record_id AS id,data FROM ssa_snapshot_records WHERE ${scope} ORDER BY record_id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
  db.$queryRaw<{total:number}[]>(Prisma.sql`SELECT count(*)::int total FROM ssa_snapshot_records WHERE ${scope}`),
  db.$queryRaw<any[]>`SELECT captured_at,payload->>'detailCoverage'='true' detail FROM ssa_daily_snapshots WHERE branch_id=${a.branchId}::uuid AND day=${day}::date`]);
 if(a.role==='VIEWER')for(const row of items){delete row.data.note;delete row.data.nextAction;delete row.data.assigneeId;}
 return {items:items.map(r=>({id:r.id,...r.data})),total:count.total,page,pageSize,day,kind,capturedAt:coverage?.captured_at||null,covered:coverage?.detail===true};
}

const relevantFields:Record<string,string>={AD:'Status',BB:'Viagem atual',AE:'Filial atual',W:'Prazo original',X:'Prazo atualizado',
 BD:'Motorista',BC:'Cavalo',BG:'Carreta',BH:'Carreta 2',AI:'Volumes',AL:'Ocorrência',Y:'Entrega'};
export async function observedHistory(a:Actor,q:any){
 const range=parse(z.object({from:z.iso.date(),to:z.iso.date(),q:z.string().trim().max(120).optional()}).refine(f=>f.from<=f.to,
  'Período histórico inválido.'),q);
 const {page,pageSize}=paging(q);
 const term=(range.q||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 if(term&&term.length<3)throw new BadRequestException('Digite pelo menos três caracteres para filtrar.');
 const privileged=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(a.role);
 const parties=privileged?Prisma.sql`,v.data->>'I',v.data->>'L',v.data->>'N',v.data->>'P'`:Prisma.empty;
 const where=Prisma.sql`b.branch_id=${a.branchId}::uuid AND b.status='PUBLISHED' AND v.reference_at>=${range.from}::date::timestamp AT TIME ZONE 'America/Bahia'
  AND v.reference_at<(${range.to}::date+1)::timestamp AT TIME ZONE 'America/Bahia'
  AND (${!term} OR position(${term} IN ssa_search_text(concat_ws(' ',v.data->>'E',v.data->>'BB',v.data->>'BC',
    v.data->>'BD',v.data->>'BG',v.data->>'BH',v.data->>'AE',v.data->>'U',v.data->>'AJ'${parties})))>0)`;
 const [rows,[count],[coverage]]=await Promise.all([
  db.$queryRaw<any[]>(Prisma.sql`SELECT v.document_id id,v.batch_id,v.reference_at,v.received_at,v.missing,v.data->>'E' number,v.data->>'BB' trip,v.data->>'AD' status,
    v.data->>'AE' branch,v.data->>'BC' tractor,v.data->>'BG' trailer,b.source,b.mode
    FROM logistics_document_versions v JOIN data_import_batches b ON b.id=v.batch_id
    WHERE ${where} ORDER BY v.reference_at DESC,v.document_id,v.batch_id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
  db.$queryRaw<{total:number}[]>(Prisma.sql`SELECT count(*)::int total FROM logistics_document_versions v JOIN data_import_batches b ON b.id=v.batch_id WHERE ${where}`),
  db.$queryRaw<{batches:number}[]>`SELECT count(*)::int batches FROM data_import_batches WHERE branch_id=${a.branchId}::uuid
   AND status='PUBLISHED' AND reference_at>=${range.from}::date::timestamp AT TIME ZONE 'America/Bahia'
   AND reference_at<(${range.to}::date+1)::timestamp AT TIME ZONE 'America/Bahia'`,
 ]);
 return {items:rows,total:count.total,batches:coverage.batches,page,pageSize};
}

export async function documentChanges(a:Actor,id:string){
 const privileged=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(a.role);
 const keys=Object.keys(relevantFields).filter(key=>privileged||key!=='BD');
 const rows=await db.$queryRaw<any[]>`WITH ordered AS (
   SELECT v.reference_at,v.received_at,v.batch_id,b.source,v.missing,v.state_digest,
     lag(v.state_digest) OVER o prior,lag(v.missing) OVER o prior_missing
   FROM logistics_document_observations v JOIN data_import_batches b ON b.id=v.batch_id
   WHERE v.document_id=${id}::uuid AND b.branch_id=${a.branchId}::uuid AND b.status='PUBLISHED'
   WINDOW o AS (ORDER BY v.reference_at,b.published_at,v.batch_id)
 ) SELECT o.reference_at,o.received_at,o.batch_id,o.source,k.field,p.payload->'data'->k.field previous,n.payload->'data'->k.field value
 FROM ordered o JOIN ssa_content p ON p.digest=o.prior JOIN ssa_content n ON n.digest=o.state_digest
 CROSS JOIN unnest(${keys}::text[]) k(field)
 WHERE o.prior<>o.state_digest AND (p.payload->'data'->k.field) IS DISTINCT FROM (n.payload->'data'->k.field)
 UNION ALL
 SELECT reference_at,received_at,batch_id,source,'missing',to_jsonb(prior_missing),to_jsonb(missing) FROM ordered
 WHERE prior_missing IS NOT NULL AND missing<>prior_missing ORDER BY reference_at DESC,received_at DESC LIMIT 200`;
 return rows.map(row=>({...row,label:relevantFields[row.field]||'Ausência no retrato'}));
}
