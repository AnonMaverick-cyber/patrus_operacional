import { Prisma } from '@prisma/client';
import { db } from '../db';
import { ensure } from '../validation';
import { type Actor } from '../access';
import { inspectUnshipped } from './unshipped';

export async function stageUnshipped(actor:Actor, filename:string, buffer:Buffer){
  const {rows,report}=inspectUnshipped(buffer);
  return db.$transaction(async tx=>{
    const [run]=await tx.$queryRaw<{id:string}[]>`INSERT INTO ssa_unshipped_runs(branch_id,actor_id,filename,hash,report)
      VALUES(${actor.branchId}::uuid,${actor.id}::uuid,${filename},${report.hash},${JSON.stringify(report)}::jsonb)
      ON CONFLICT(branch_id,hash) DO UPDATE SET hash=excluded.hash RETURNING id`;
    if(!report.errors.length){
      await tx.$executeRaw`INSERT INTO ssa_unshipped_rows(run_id,document_key,line,payload,raw_cells,rules)
        SELECT ${run.id}::uuid,r.key,r.line,r.values,r.raw,r.rules FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS r(key text,line integer,values jsonb,raw jsonb,rules text[]) ON CONFLICT DO NOTHING`;
    }
    return {id:run.id,...report};
  },{timeout:60000});
}

export async function publishUnshipped(actor:Actor,id:string,coverage:string){
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId+'unshipped'}))`;
    const [run]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unshipped_runs WHERE id=${id}::uuid AND branch_id=${actor.branchId}::uuid FOR UPDATE`;
    ensure(run&&!run.report.errors.length,'Prévia inválida.');
    if(run.published_at)return {id};
    const [previous]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
    ensure(!previous||previous.received_at<=run.received_at,'Já existe uma consulta mais recente.');
    ensure(!previous?.coverage||previous.coverage===coverage,'A cobertura informada difere da consulta ativa. Confira o período e os filtros no Benner.');
    const prior=previous?.id??null;
    await tx.$executeRaw`INSERT INTO ssa_unshipped_changes(run_id,document_key,kind,previous_run)
      SELECT ${id}::uuid,coalesce(n.document_key,p.document_key),
        CASE WHEN n.document_key IS NULL THEN 'absent' WHEN p.document_key IS NULL THEN 'new' ELSE 'changed' END,${prior}::uuid
      FROM (SELECT * FROM ssa_unshipped_rows WHERE run_id=${id}::uuid) n
      FULL JOIN (SELECT * FROM ssa_unshipped_rows WHERE run_id=${prior}::uuid) p USING(document_key)
      WHERE n.payload IS DISTINCT FROM p.payload OR n.raw_cells IS DISTINCT FROM p.raw_cells`;
    await tx.$executeRaw`UPDATE ssa_unshipped_runs SET published_at=clock_timestamp(),published_by=${actor.id}::uuid,coverage=${coverage},
      comparison=(SELECT coalesce(jsonb_object_agg(kind,n),'{}') FROM (SELECT kind,count(*) n FROM ssa_unshipped_changes WHERE run_id=${id}::uuid GROUP BY kind) grouped)
      WHERE id=${id}::uuid`;
    return {id};
  });
}

export async function readUnshipped(actor:Actor,search:string,page:number,rule:string){
  const [run]=await db.$queryRaw<any[]>`SELECT id,filename,published_at,report,comparison,coverage FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
  if(!run)return null;
  const where=Prisma.sql`WHERE run_id=${run.id}::uuid AND (${!rule} OR ${rule}=ANY(rules)) AND position(lower(${search}) in lower(concat_ws(' ',payload->>'document_number',payload->>'document_series',payload->>'current_branch',payload->>'operational_route',payload->>'document_status')))>0`;
  const items=await db.$queryRaw<any[]>(Prisma.sql`SELECT document_key,line,payload-'sender_name'-'recipient_name'-'service_customer'-'invoice_numbers'-'freight_value'-'total_value' AS data,rules FROM ssa_unshipped_rows ${where} ORDER BY line LIMIT 30 OFFSET ${(page-1)*30}`);
  const [counts]=await db.$queryRaw<any[]>(Prisma.sql`SELECT count(*)::int AS total,sum((payload->>'volume_count')::numeric)::text AS volumes FROM ssa_unshipped_rows ${where}`);
  return {id:run.id,publishedAt:run.published_at,comparison:run.comparison,coverage:run.coverage,audits:run.report.audits,items,...counts};
}
