import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor,authorize,can } from '../access';
import { db, transaction, Tx } from '../db';
import { ensure, parse } from '../validation';
import { recordEvent, requireTrip, tripField, noteField } from './yard';

const docIds=z.array(z.uuid()).min(1).max(500).transform(ids=>[...new Set(ids)]);
const instant=z.iso.datetime({offset:true}).transform(x=>new Date(x));
export async function assignees(a:Actor,query:unknown=''){
  const search=parse(z.string().trim().max(100),query||'');
  const users=await db.user.findMany({where:{active:true,OR:[{branchId:a.branchId},{branches:{some:{branchId:a.branchId}}}],
    ...(search?{name:{contains:search,mode:'insensitive' as const}}:{})},select:{id:true,name:true,role:true,permissions:true,email:true,branchId:true,mustChangePassword:true},orderBy:{name:'asc'},take:50});
  return {rows:users.filter(u=>can(u,'operational','treat')).map(({id,name,role})=>({id,name,role}))};
}
export async function checkDocuments(tx:Tx,b:string,ids:string[]){
  const [count]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM logistics_documents WHERE branch_id=${b}::uuid AND active AND id::text IN (${Prisma.join(ids)})`;
  ensure(count.n===ids.length,'Documento não pertence à filial.');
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
