import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Actor } from '../access';
import { db, transaction, Tx } from '../db';
import { audit } from '../ledger';
import { ensure, parse } from '../validation';
import {unloadingEstimate} from './unloading-estimate';
import {bahiaDay,facts} from './deadlines';
import {Prisma} from '@prisma/client';
import {eventAlert} from './alerts';

export const tripField = z.string().trim().min(1).max(160);
export const noteField = z.string().trim().max(2000);
const mismatchKinds = ['missing','excess','damage','unknown_document','other_branch','unidentified','pending_check'] as const;
const change = z.object({
  trip: tripField,
  action: z.enum(['arrive','assign','position','start','pause','resume','volume','discrepancy','finish','check','release']),
  quantity: z.number().int().min(1).max(1000000).optional(),
  scan: z.string().trim().min(1).max(180).optional(), kind: z.enum(mismatchKinds).optional(),
  note: noteField.default(''), checker: z.string().trim().max(150).default(''), team: z.string().trim().max(300).default(''),
  dockId: z.uuid().optional(), withReservations: z.boolean().default(false), version: z.number().int().positive().optional()
});
export const states: Record<string, [string[],string]> = {
  assign:[['arrived'],'assigned'], position:[['assigned'],'positioned'], start:[['assigned','positioned'],'unloading'],
  pause:[['unloading'],'paused'], resume:[['paused'],'unloading'], finish:[['unloading'],'finished'],
  check:[['finished'],'checking'], release:[['checking'],'released']
};
export function nextState(current:string, action:string) {
  if (action==='volume' && current==='unloading') return current;
  if (action==='discrepancy' && ['unloading','paused','finished','checking'].includes(current)) return current;
  const transition=states[action];
  if (!transition?.[0].includes(current)) throw new ConflictException('Etapa incompatível com a situação atual da carreta.');
  return transition[1];
}
export async function recordEvent(tx:Tx, actor:Actor, kind:string, detail:object, trip:string|null=null, key:string|null=null, fingerprint:string|null=null) {
  const [event]=await tx.$queryRaw<{seq:string}[]>`INSERT INTO ssa_events(branch_id,user_id,kind,detail,trip,request_key,fingerprint)
    VALUES(${actor.branchId}::uuid,${actor.id}::uuid,${kind},${JSON.stringify(detail)}::jsonb,${trip},${key}::uuid,${fingerprint}) RETURNING seq::text`;
  await audit(tx,actor,kind,'torre-ssa',trip || (detail as any).id || actor.branchId,detail);
  await eventAlert(tx,actor,kind,event.seq,trip);
}
export async function requireTrip(tx:Tx, branch:string, trip:string) {
  const [r] = await tx.$queryRaw<{ok:boolean}[]>`SELECT EXISTS(SELECT FROM logistics_documents
    WHERE branch_id=${branch}::uuid AND active AND trim(data->>'BB')=${trip}) OR EXISTS(SELECT FROM ssa_unloading
    WHERE branch_id=${branch}::uuid AND trip=${trip}) AS ok`;
  ensure(r.ok,'Viagem não encontrada na filial.');
}
export async function yard(actor:Actor) {
  const b=actor.branchId;
  const docks=await db.$queryRaw<any[]>`SELECT d.id,d.name,d.status,s.trip,s.status AS operation,s.arrived_at,s.started_at,s.checker,r.id AS reservation_id,r.trip AS reserved_trip
    FROM ssa_docks d LEFT JOIN ssa_unloading s ON s.dock_id=d.id AND s.status<>'released'
    LEFT JOIN ssa_dock_reservations r ON r.dock_id=d.id AND r.ended_at IS NULL WHERE d.branch_id=${b}::uuid ORDER BY d.name`;
  const sessions=await db.$queryRaw<any[]>`SELECT s.*,d.name AS dock,q.position AS queue_position, (s.expected-s.confirmed) AS balance,
    greatest(0,s.expected-s.confirmed) AS remaining, round(s.confirmed*100.0/nullif(s.expected,0),1)::float8 AS progress,
    (SELECT count(*)::int FROM ssa_discrepancies e WHERE e.branch_id=s.branch_id AND e.trip=s.trip) AS discrepancies,
    extract(epoch FROM coalesce(s.finished_at,now())-s.started_at)::int - s.pause_seconds
       - coalesce(extract(epoch FROM now()-s.paused_at)::int,0) AS active_seconds
    FROM ssa_unloading s LEFT JOIN ssa_docks d ON d.id=s.dock_id LEFT JOIN ssa_yard_queue q ON q.branch_id=s.branch_id AND q.trip=s.trip WHERE s.branch_id=${b}::uuid
      AND (s.status<>'released' OR s.released_at >= now()-interval '1 day') ORDER BY s.arrived_at`;
  const priorities=await db.$queryRaw<any[]>(Prisma.sql`${facts(b,bahiaDay(),7)} SELECT trip,min(priority) priority,min(selected_due) due FROM facts WHERE NOT delivered AND NOT missing AND NOT historical_only GROUP BY trip`);
  const now=new Date();
  return {docks:docks.map(d=>({...d,status:({arrived:'reserved',assigned:'reserved',positioned:'positioning',unloading:'unloading',paused:'unloading',finished:'checking',checking:'checking'} as Record<string,string>)[d.operation]||(d.reservation_id?'reserved':d.status)})),
    sessions:sessions.map(s=>({...s,...unloadingEstimate(s,now),priority:priorities.find(p=>p.trip===s.trip)?.priority||'P4',due:priorities.find(p=>p.trip===s.trip)?.due||null}))};
}
export async function changeDock(actor:Actor, input:unknown,id?:string) {
  const row=parse(z.object({name:z.string().trim().min(1).max(80).optional(),status:z.enum(['available','blocked','maintenance','loading']).default('available')}),input);
  return transaction(async tx=>{
    let docs:{id:string}[];
    if(id){
      parse(z.uuid(),id);
      docs=await tx.$queryRaw`UPDATE ssa_docks d SET status=${row.status} WHERE id=${id}::uuid AND branch_id=${actor.branchId}::uuid
        AND NOT EXISTS (SELECT FROM ssa_unloading s WHERE s.dock_id=d.id AND s.status<>'released')
        AND NOT EXISTS (SELECT FROM ssa_dock_reservations r WHERE r.dock_id=d.id AND r.ended_at IS NULL) RETURNING id`;
      ensure(docs.length,'Doca inexistente ou ocupada.');
    }else{
      ensure(row.name,'Informe a identificação da doca.');
      docs=await tx.$queryRaw`INSERT INTO ssa_docks(branch_id,name,status) VALUES(${actor.branchId}::uuid,${row.name},${row.status}) ON CONFLICT DO NOTHING RETURNING id`;
      ensure(docs.length,'Doca já cadastrada.');
    }
    await recordEvent(tx,actor,'dock',{id:docs[0].id,...row}); return docs[0];
  });
}
export async function unloading(actor:Actor,input:unknown,keyInput:unknown,supervise:boolean) {
  const p=parse(change,input), key=parse(z.uuid(),keyInput);
  const hash=createHash('sha256').update(JSON.stringify(p)).digest('hex');
  const b=actor.branchId;
  return transaction(async tx=>{
    // Serialize mutations per trip, including the first physical arrival.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${b}),hashtext(${p.trip}))`;
    const [prior]=await tx.$queryRaw<{fingerprint:string,detail:any}[]>`SELECT fingerprint,detail FROM ssa_events
      WHERE branch_id=${b}::uuid AND user_id=${actor.id}::uuid AND request_key=${key}::uuid`;
    if(prior){ensure(prior.fingerprint===hash,'Chave de repetição utilizada para outro lançamento.');return prior.detail;}
    const [s]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unloading WHERE branch_id=${b}::uuid AND trip=${p.trip} FOR UPDATE`;
    if(p.action==='arrive'){
      if(s) throw new ConflictException('Chegada já registrada.');
      const manifests=await tx.$queryRaw<any[]>`SELECT count(*)::int AS n,sum((data->>'AI')::int)::int AS expected,
        max(data->>'BD') AS driver,max(data->>'BC') AS tractor,concat_ws(' / ',max(data->>'BG'),max(data->>'BH')) AS trailers,
        count(DISTINCT nullif(data->>'BD',''))>1 OR count(DISTINCT nullif(data->>'BC',''))>1 OR count(DISTINCT nullif(data->>'BG',''))>1
        OR count(DISTINCT nullif(data->>'BH',''))>1 OR count(DISTINCT nullif(data->>'BF',''))>1 AS ambiguous
        FROM logistics_documents WHERE branch_id=${b}::uuid AND trim(data->>'BB')=${p.trip} AND active AND NOT missing AND NOT historical_only AND nullif(data->>'Y','') IS NULL`;
      const m=manifests[0]; ensure(m.n>0,'Nenhum documento pendente nesta viagem.');ensure(!m.ambiguous,'Identificadores divergentes. Concilie a viagem antes da chegada.');
      const [unknown]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM logistics_documents WHERE branch_id=${b}::uuid AND trim(data->>'BB')=${p.trip} AND active AND NOT missing AND NOT historical_only AND nullif(data->>'Y','') IS NULL AND data->>'AI' IS NULL`;
      ensure(!unknown.n,'Há documentos sem quantidade prevista de volumes. Concilie as quantidades antes de congelar o manifesto.');
      await tx.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,driver,tractor,trailers)
        VALUES(${b}::uuid,${p.trip},'arrived',${m.expected},${m.n},${m.driver||''},${m.tractor||''},${m.trailers})`;
      await tx.$executeRaw`INSERT INTO ssa_manifest(branch_id,trip,document_id,expected)
        SELECT branch_id,${p.trip},id,(data->>'AI')::int FROM logistics_documents WHERE branch_id=${b}::uuid AND trim(data->>'BB')=${p.trip}
        AND active AND NOT missing AND NOT historical_only AND nullif(data->>'Y','') IS NULL`;
    }else{
      ensure(s,'Registre a chegada ao pátio.');
      if(p.version && p.version!==s.version) throw new ConflictException('A operação foi atualizada. Confira a versão atual.');
      const state=nextState(s.status,p.action);
      if(p.action==='assign'){
        ensure(supervise,'Atribuição de doca requer supervisão.');ensure(p.dockId,'Informe a doca.');
        const [dock]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_docks WHERE branch_id=${b}::uuid AND id=${p.dockId}::uuid FOR UPDATE`;
        ensure(dock?.status==='available','Doca indisponível.');
        const busy=await tx.$queryRaw<any[]>`SELECT trip FROM ssa_unloading WHERE dock_id=${p.dockId}::uuid AND status<>'released'`;
        if(busy.length)throw new ConflictException('Doca ocupada.');
        const reservations=await tx.$queryRaw<{trip:string;dock_id:string}[]>`SELECT trip,dock_id FROM ssa_dock_reservations WHERE branch_id=${b}::uuid AND ended_at IS NULL AND (dock_id=${p.dockId}::uuid OR trip=${p.trip}) FOR UPDATE`;
        ensure(reservations.every(r=>r.trip===p.trip&&r.dock_id===p.dockId),'Doca reservada para outra viagem ou viagem com outra doca reservada.');
        await tx.$executeRaw`UPDATE ssa_dock_reservations SET ended_at=clock_timestamp(),end_reason='Reserva utilizada na atribuição' WHERE branch_id=${b}::uuid AND trip=${p.trip} AND ended_at IS NULL`;
        await tx.$executeRaw`DELETE FROM ssa_yard_queue WHERE branch_id=${b}::uuid AND trip=${p.trip}`;
      }
      if(p.action==='start') ensure(p.checker && p.team,'Informe conferente e equipe.');
      if(p.action==='pause') ensure(p.note,'Informe a causa da pausa.');
      if(p.action==='volume'){
        ensure(p.quantity,'Informe a quantidade confirmada.');
        if(p.scan){ensure(p.quantity===1,'Uma leitura individual confirma um volume.');ensure(!/^\d{44}$/.test(p.scan),'Chave fiscal não identifica um volume individual.');}
        const n=await tx.$executeRaw`INSERT INTO ssa_volume_records(branch_id,trip,quantity,scan) VALUES(${b}::uuid,${p.trip},${p.quantity},${p.scan||null}) ON CONFLICT DO NOTHING`;
        ensure(n===1,'Volume já registrado nesta descarga.');
      }
      if(p.action==='discrepancy'){
        ensure(p.kind&&p.quantity&&p.note,'Informe tipo, quantidade e descrição da divergência.');
        await tx.$executeRaw`INSERT INTO ssa_discrepancies(branch_id,trip,kind,quantity,note,user_id) VALUES
          (${b}::uuid,${p.trip},${p.kind},${p.quantity},${p.note},${actor.id}::uuid)`;
      }
      if(['finish','release'].includes(p.action)){
        const [v]=await tx.$queryRaw<any[]>`SELECT count(*)::int AS n,
          coalesce(sum(quantity) FILTER (WHERE kind='missing'),0)::int AS missing,coalesce(sum(quantity) FILTER(WHERE kind='excess'),0)::int AS excess
          FROM ssa_discrepancies WHERE branch_id=${b}::uuid AND trip=${p.trip}`;
        ensure(s.expected-s.confirmed===v.missing-v.excess,'Registre os volumes faltantes ou excedentes para conciliar o saldo da descarga.');
        if(v.n>0)ensure(supervise&&p.withReservations&&p.note,'Conclusão com ressalvas exige justificativa e autorização da supervisão.');
      }
      await tx.$executeRaw`UPDATE ssa_unloading SET status=${state},version=version+1,
        dock_id=CASE WHEN ${p.action}='assign' THEN ${p.dockId||null}::uuid ELSE dock_id END,
        checker=CASE WHEN ${p.action}='start' THEN ${p.checker} ELSE checker END,
        team=CASE WHEN ${p.action}='start' THEN ${p.team} ELSE team END,
        confirmed=confirmed+${p.action==='volume'?p.quantity!:0},started_at=CASE WHEN ${p.action}='start' THEN now() ELSE started_at END,
        paused_at=CASE WHEN ${p.action}='pause' THEN now() WHEN ${p.action}='resume' THEN NULL ELSE paused_at END,
        pause_seconds=pause_seconds+CASE WHEN ${p.action}='resume' THEN extract(epoch FROM now()-paused_at)::int ELSE 0 END,
        finished_at=CASE WHEN ${p.action}='finish' THEN now() ELSE finished_at END,released_at=CASE WHEN ${p.action}='release' THEN now() ELSE released_at END
        WHERE branch_id=${b}::uuid AND trip=${p.trip}`;
    }
    const [result]=await tx.$queryRaw<any[]>`SELECT trip,status,version,expected,confirmed,driver,dock_id FROM ssa_unloading WHERE branch_id=${b}::uuid AND trip=${p.trip}`;
    await recordEvent(tx,actor,p.action,{...p,...result},p.trip,key,hash); return {...p,...result};
  });
}

