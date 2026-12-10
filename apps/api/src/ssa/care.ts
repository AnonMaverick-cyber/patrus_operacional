import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor,authorize,can } from '../access';
import { db, transaction, Tx } from '../db';
import { ensure, parse } from '../validation';
import { recordEvent, requireTrip, tripField, noteField } from './yard';
import { appointmentAssessment,assessAppointments } from './appointment-risk';
import { bahiaDay, checkedDay } from './deadlines';

const docIds=z.array(z.uuid()).min(1).max(500).transform(ids=>[...new Set(ids)]);
const instant=z.iso.datetime({offset:true}).transform(x=>new Date(x));
export async function assignees(a:Actor,query:unknown=''){
  const search=parse(z.string().trim().max(100),query||'');
  const users=await db.user.findMany({where:{active:true,OR:[{branchId:a.branchId},{branches:{some:{branchId:a.branchId}}}],
    ...(search?{name:{contains:search,mode:'insensitive' as const}}:{})},select:{id:true,name:true,role:true,permissions:true,email:true,branchId:true,mustChangePassword:true},orderBy:{name:'asc'},take:50});
  return {rows:users.filter(u=>can(u,'operational','treat')).map(({id,name,role})=>({id,name,role}))};
}
const fields=z.object({status:z.enum(['identified','needed','requested','pending','confirmed','reschedule','cancelled','delivered']),
  windowStart:instant.nullable(), windowEnd:instant.nullable(), protocol:z.string().trim().max(200), note:noteField,
  details:z.object({order:z.string().max(200).optional(),contact:z.string().max(200).optional(),address:z.string().max(500).optional(),
    vehicle:z.string().max(200).optional(),customer:z.string().max(200).optional(),evidence:z.string().max(500).optional()})});
export async function checkDocuments(tx:Tx,b:string,ids:string[]){
  const [count]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM logistics_documents WHERE branch_id=${b}::uuid AND active AND id::text IN (${Prisma.join(ids)})`;
  ensure(count.n===ids.length,'Documento não pertence à filial.');
}
export async function appointments(a:Actor,query:any={}){
  const selectedDay=query.day?checkedDay(query.day):null;
  const from=query.from?parse(instant,query.from):selectedDay?new Date(selectedDay+'T00:00:00-03:00'):null;
  const to=query.to?parse(instant,query.to):selectedDay?new Date(+new Date(selectedDay+'T00:00:00-03:00')+86400000):null;
  ensure(!from||!to||+to>+from,'Intervalo de agendamentos inválido.');
  const page=parse(z.coerce.number().int().min(1).max(100000),query.page||1);
  const pageSize=parse(z.coerce.number().int().min(1).max(100),query.pageSize||100);
  const status=query.status?parse(fields.shape.status,query.status):null;
  const documentId=query.documentId?parse(z.uuid(),query.documentId):null;
  const recipient = parse(z.string().trim().max(150),query.recipient ?? '');
  const unit = parse(z.string().trim().max(150),query.unit ?? '');
  const riskOnly=query.riskOnly==='true',today=bahiaDay(),calendar=query.calendar==='true';
  if (calendar) ensure(from && to && !riskOnly && +to - +from <= 31 * 86400000,
    'Informe um intervalo de até 31 dias para o calendário.');
  const where=Prisma.sql`WHERE p.branch_id=${a.branchId}::uuid
    AND (${from}::timestamptz IS NULL OR coalesce(p.window_end,p.window_start)>=${from})
    AND (${to}::timestamptz IS NULL OR p.window_start<${to})
    AND (${status}::text IS NULL OR p.status=${status})
    AND (${!riskOnly} OR p.status='confirmed')
    AND EXISTS(SELECT 1 FROM ssa_appointment_documents joined
      JOIN logistics_documents doc ON doc.id=joined.document_id AND doc.branch_id=p.branch_id
      WHERE joined.appointment_id=p.id AND (${documentId}::uuid IS NULL OR joined.document_id=${documentId}::uuid)
      AND (${recipient}='' OR strpos(lower(doc.data->>'N'),lower(${recipient}))>0)
      AND (${unit}='' OR strpos(lower(doc.data->>'AE'),lower(${unit}))>0))`;
  const [summary]=await db.$queryRaw<any[]>(Prisma.sql`SELECT count(*)::int total,
    count(*) FILTER(WHERE p.status IN ('identified','needed'))::int needed,
    count(*) FILTER(WHERE p.status IN ('requested','pending'))::int pending,
    count(*) FILTER(WHERE p.status='confirmed')::int confirmed,
    count(*) FILTER(WHERE (p.window_start AT TIME ZONE 'America/Bahia')::date=${today}::date)::int today,
    count(*) FILTER(WHERE (p.window_start AT TIME ZONE 'America/Bahia')::date=${today}::date+1)::int tomorrow,
    count(*) FILTER(WHERE p.status='reschedule')::int reschedule FROM ssa_appointments p ${where}`);
  if (calendar) {
    const days = await db.$queryRaw<{day:string; total:number}[]>(Prisma.sql`
      WITH matching AS (
        SELECT p.window_start,coalesce(p.window_end,p.window_start) window_end
        FROM ssa_appointments p ${where}
      ), days AS (
        SELECT value::date AS calendar_date FROM generate_series(
          date_trunc('day',${from}::timestamptz AT TIME ZONE 'America/Bahia'),
          date_trunc('day',(${to}::timestamptz - interval '1 millisecond') AT TIME ZONE 'America/Bahia'),
          interval '1 day') d(value)
      )
      SELECT calendar_date::text AS "day", count(m.window_start)::int AS total FROM days
      LEFT JOIN matching m ON m.window_start < ((calendar_date+1)::timestamp AT TIME ZONE 'America/Bahia')
        AND m.window_end >= (calendar_date::timestamp AT TIME ZONE 'America/Bahia')
      GROUP BY calendar_date ORDER BY calendar_date`);
    return {rows:[],page:1,pageSize,total:summary.total,summary,days};
  }
  const fetchRows=(offset:number,limit:number)=>db.$queryRaw<any[]>(Prisma.sql`SELECT p.*,array_agg(d.id ORDER BY d.id) documents,array_agg(d.data->>'E' ORDER BY d.id) document_numbers,
    jsonb_agg(DISTINCT jsonb_build_object('trip',trim(d.data->>'BB'),'stage',local.status)) cargo,
    sum((d.data->>'AI')::int)::int volumes,sum(COALESCE(NULLIF(d.data->>'AG','')::numeric,0))::float8 weight,
    array_agg(DISTINCT d.data->>'AD') statuses,array_agg(DISTINCT d.data->>'AE') branches
    FROM ssa_appointments p JOIN ssa_appointment_documents ad ON ad.appointment_id=p.id JOIN logistics_documents d ON d.id=ad.document_id
    LEFT JOIN LATERAL (SELECT u.status FROM ssa_manifest m JOIN ssa_unloading u USING(branch_id,trip) WHERE m.document_id=d.id AND m.branch_id=p.branch_id ORDER BY u.arrived_at DESC LIMIT 1)local ON true
    ${where} GROUP BY p.id ORDER BY p.window_start NULLS LAST,p.id LIMIT ${limit} OFFSET ${offset}`);
  let rows:any[],total=summary.total;
  if(riskOnly && summary.total){
    rows=[];total=0;
    const assess=await appointmentAssessment(a.branchId);
    for(let offset=0;offset<summary.total;offset+=250){
      const candidates=assess(await fetchRows(offset,250));
      for(const candidate of candidates as any[]){
        if(candidate.risk!==true)continue;
        if(total>=(page-1)*pageSize&&rows.length<pageSize)rows.push(candidate);
        total++;
      }
    }
  }else rows=summary.total?await assessAppointments(a.branchId,await fetchRows((page-1)*pageSize,pageSize)):[];
  if(a.role==='VIEWER')for(const row of rows){row.details={};row.note='';}
  return {rows,page,pageSize,total,summary:{...summary,risk:riskOnly?total:null},riskPopulation:riskOnly?'Janelas confirmadas com previsão operacional suficiente e risco calculado.':null};
}
export async function saveAppointment(a:Actor,input:unknown,id?:string,keyInput?:string){
  const p=parse(fields.partial().extend({documents:docIds.optional(), version:z.number().int().positive().optional(),
    rescheduleReason:noteField.optional()}),input);
  if(id)parse(z.uuid(),id);
  const key=keyInput?parse(z.uuid(),keyInput):null;
  return transaction(async tx=>{
    if(key){
      const [prior]=await tx.$queryRaw<any[]>`SELECT detail FROM ssa_events WHERE branch_id=${a.branchId}::uuid AND user_id=${a.id}::uuid AND request_key=${key}::uuid`;
      if(prior){ensure(prior.detail.command===JSON.stringify([id||null,p]),'Chave já usada para outra operação.');return {id:prior.detail.id};}
    }
    let saved:any={};
    if(id){
      [saved]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_appointments WHERE branch_id=${a.branchId}::uuid AND id=${id}::uuid FOR UPDATE`;
      ensure(saved,'Agendamento não encontrado.');if(p.version&&saved.version!==p.version)throw new ConflictException('Agendamento atualizado por outro operador.');
    }
    if(!id)ensure(p.documents?.length,'Selecione ao menos um documento.');
    const status=p.status??saved.status??'needed';
    const begin=p.windowStart===undefined?saved.window_start||null:p.windowStart, end=p.windowEnd===undefined?saved.window_end||null:p.windowEnd;
    ensure(!end||(begin&&+end>=+begin),'Janela de agendamento inválida.');
    ensure(status!=='confirmed'||(begin&&end),'Para confirmar, informe o início e o fim da janela.');
    const rescheduled = Boolean(id && saved.window_start &&
      (Number(saved.window_start)!==Number(begin) || Number(saved.window_end)!==Number(end)));
    if(rescheduled) ensure(p.rescheduleReason?.trim(),'Informe o motivo da mudança da janela.');
    const protocol=p.protocol??saved.protocol??'',note=p.note??saved.note??'',details=JSON.stringify({...saved.details,...p.details});
    const confirmed=status==='confirmed'?(saved.status==='confirmed' && +saved.window_start===+begin && +saved.window_end===+end?saved.confirmed_at:new Date()):null;
    let appointmentId=id;
    if(appointmentId){
      await tx.$executeRaw`UPDATE ssa_appointments SET window_start=${begin},window_end=${end},status=${status},protocol=${protocol},
        note=${note},details=${details}::jsonb,confirmed_at=${confirmed},updated_at=now(),version=version+1,user_id=${a.id}::uuid WHERE id=${appointmentId}::uuid`;
    }else{
      const [row]=await tx.$queryRaw<{id:string}[]>`INSERT INTO ssa_appointments(branch_id,status,window_start,window_end,protocol,note,details,confirmed_at,user_id)
        VALUES(${a.branchId}::uuid,${status},${begin},${end},${protocol},${note},${details}::jsonb,${confirmed},${a.id}::uuid) RETURNING id`;
      appointmentId=row.id;
    }
    if(p.documents){
      await checkDocuments(tx,a.branchId,p.documents);
      await tx.$executeRaw`DELETE FROM ssa_appointment_documents WHERE appointment_id=${appointmentId}::uuid`;
      await tx.$executeRaw`INSERT INTO ssa_appointment_documents(appointment_id,document_id) SELECT ${appointmentId}::uuid,id FROM logistics_documents WHERE branch_id=${a.branchId}::uuid AND id::text IN (${Prisma.join(p.documents)})`;
    }
    await recordEvent(tx,a,id?'appointment_changed':'appointment_created',{id:appointmentId,status,windowStart:begin,windowEnd:end,
      ...(rescheduled ? {previousStart:saved.window_start,previousEnd:saved.window_end,reason:p.rescheduleReason} : {}),
      command:JSON.stringify([id||null,p])},null,key);
    return {id:appointmentId};
  });
}
export async function appointmentHistory(actor:Actor,id:string) {
  parse(z.uuid(),id);
  return {rows:await db.$queryRaw`SELECT e.seq::text AS id, e.created_at, u.name AS author,
    e.detail->>'status' AS status, e.detail->>'previousStart' AS previous_start,
    e.detail->>'previousEnd' AS previous_end, e.detail->>'windowStart' AS window_start,
    e.detail->>'windowEnd' AS window_end,
    CASE WHEN ${actor.role}<>'VIEWER' THEN e.detail->>'reason' END AS reason
    FROM ssa_events e JOIN users u ON u.id=e.user_id
    WHERE e.branch_id=${actor.branchId}::uuid AND e.detail->>'id'=${id}
      AND e.kind IN ('appointment_created','appointment_changed')
    ORDER BY e.seq DESC LIMIT 100`};
}
export async function treatments(a:Actor,id?:string){
  if(id)parse(z.uuid(),id);
  return {rows:await db.$queryRaw`SELECT t.*,u.name AS assignee,d.data->>'E' AS number FROM ssa_treatments t LEFT JOIN users u ON u.id=t.assignee_id
    JOIN logistics_documents d ON d.id=t.document_id WHERE t.branch_id=${a.branchId}::uuid AND (${id||null}::uuid IS NULL OR t.document_id=${id||null}::uuid)
    ORDER BY t.created_at DESC LIMIT 100`};
}
export async function treat(a:Actor,input:unknown){
  const p=parse(z.object({documents:docIds,assigneeId:z.uuid().optional(),status:z.enum(['analysis','awaiting_unloading','awaiting_branch','awaiting_appointment','awaiting_client','awaiting_resolution','action_taken','resolved']),
    previousTreatmentId:z.uuid().nullable().optional(),note:noteField.min(1),nextAction:noteField.default(''),dueAt:instant.optional()}),input);
  return transaction(async tx=>{
    await checkDocuments(tx,a.branchId,p.documents);
    let previousOwner:string|null=null;
    if(p.previousTreatmentId!==undefined){
      ensure(p.documents.length===1,'A continuidade exige um documento.');
      const [latest]=await tx.$queryRaw<{id:string;assignee_id:string|null}[]>`SELECT id,assignee_id FROM ssa_treatments
        WHERE document_id=${p.documents[0]}::uuid AND branch_id=${a.branchId}::uuid ORDER BY created_at DESC,id DESC LIMIT 1`;
      if((latest?.id??null)!==p.previousTreatmentId)throw new ConflictException('A tratativa mudou. Volte à lista e atualize a consulta antes de continuar.');
      previousOwner=latest?.assignee_id??null;
    }
    if(p.assigneeId&&p.assigneeId!==a.id&&p.assigneeId!==previousOwner) authorize(a,'operational','approve');
    const assignee=p.assigneeId||a.id;
    const user=await tx.user.findFirst({where:{id:assignee,active:true,OR:[{branchId:a.branchId},{branches:{some:{branchId:a.branchId}}}]}});
    ensure(user&&can(user,'operational','treat'),'Responsável indisponível na filial.');
    await tx.$executeRaw`INSERT INTO ssa_treatments(branch_id,document_id,assignee_id,status,note,next_action,due_at,user_id)
      SELECT branch_id,id,${assignee}::uuid,${p.status},${p.note},${p.nextAction},${p.dueAt||null},${a.id}::uuid FROM logistics_documents
      WHERE branch_id=${a.branchId}::uuid AND id::text IN (${Prisma.join(p.documents)})`;
    await recordEvent(tx,a,'treatment',p); return {count:p.documents.length};
  });
}
export async function overridePriority(a:Actor,input:unknown){
  const p=parse(z.object({documentId:z.uuid().optional(),trip:tripField.optional(),priority:z.enum(['P0','P1','P2','P3','P4']),note:noteField.min(3)}),input);
  ensure(!!p.documentId!==!!p.trip,'Identifique um documento ou uma viagem.');
  return transaction(async tx=>{
    if(p.documentId)await checkDocuments(tx,a.branchId,[p.documentId]);else await requireTrip(tx,a.branchId,p.trip!);
    await tx.$executeRaw`INSERT INTO ssa_priority_overrides(branch_id,document_id,trip,priority,note,user_id) VALUES
      (${a.branchId}::uuid,${p.documentId||null}::uuid,${p.trip||null},${p.priority},${p.note},${a.id}::uuid)`;
    await recordEvent(tx,a,'priority',p,p.trip);return p;
  });
}
