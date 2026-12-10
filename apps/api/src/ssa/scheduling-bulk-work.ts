import { ConflictException } from '@nestjs/common';
import { can, type Actor } from '../access';
import { db } from '../db';
import { ensure } from '../validation';

export type ExtraAction = {action:'priority'; priority:string} | {action:'restore'} |
  {action:'support'; targetId:string; note:string};
type State = {ownerId:string|null; ownerName:string|null; status:string|null; reason:string|null; priority:string|null};

export function changeExtra(actor:Actor, item:{id:string;version:number}, cmd:ExtraAction) {
  return db.$transaction(async tx => {
    const [doc] = await tx.$queryRaw<{eligible:boolean}[]>`
      SELECT active AND NOT missing AND NOT historical_only AS eligible FROM logistics_documents
      WHERE branch_id=${actor.branchId}::uuid AND id=${item.id}::uuid FOR UPDATE`;
    ensure(doc?.eligible,'Documento indisponível nesta filial.');
    const [row] = await tx.$queryRaw<(State & {version:number})[]>`
      SELECT w.version, w.owner_id AS "ownerId", u.name AS "ownerName", w.status, w.reason, w.priority
      FROM ssa_scheduling_work w LEFT JOIN users u ON u.id=w.owner_id
      WHERE w.branch_id=${actor.branchId}::uuid AND w.document_id=${item.id}::uuid`;
    const {version,...previous} = row ?? {version:0,ownerId:null,ownerName:null,status:null,reason:null,priority:null};
    if (version !== item.version) throw new ConflictException('A versão mudou após a prévia.');
    const current = {...previous};
    let note:string;
    if (cmd.action === 'restore') {
      const [event] = await tx.$queryRaw<{version:number; previous:State}[]>`
        SELECT version,previous FROM ssa_scheduling_work_events WHERE branch_id=${actor.branchId}::uuid
        AND document_id=${item.id}::uuid AND action='clear' ORDER BY version DESC LIMIT 1`;
      ensure(!current.status && event?.previous.status,'Nenhum status limpo para restaurar.');
      current.status = event.previous.status;
      current.reason = event.previous.reason;
      note = 'Restaurado o status anterior à limpeza da versão '+event.version+': '+current.status;
    } else if (cmd.action === 'priority') {
      current.priority = cmd.priority;
      note = 'Prioridade alterada para '+cmd.priority;
    } else {
      const person = await tx.user.findFirst({where:{id:cmd.targetId,active:true,pendingApproval:false,
        OR:[{branchId:actor.branchId},{branches:{some:{branchId:actor.branchId}}}]}});
      ensure(person && can(person,'operational') && can(person,'operational','treat'),'Destinatário de apoio indisponível.');
      note = 'Apoio solicitado a '+person.name+': '+cmd.note;
      await tx.notification.create({data:{branchId:actor.branchId,userId:person.id,
        key:`scheduling-support:${actor.branchId}:${item.id}:${version+1}`,
        title:'Solicitação de apoio na tratativa',message:actor.name+': '+cmd.note,link:'/operacional/agendamento'}});
    }
    await tx.$executeRaw`
      INSERT INTO ssa_scheduling_work(branch_id,document_id,status,reason,priority,version)
      VALUES (${actor.branchId}::uuid,${item.id}::uuid,${current.status},${current.reason},${current.priority},${version+1})
      ON CONFLICT (branch_id,document_id) DO UPDATE SET status=excluded.status,reason=excluded.reason,
        priority=excluded.priority,version=excluded.version`;
    await tx.$executeRaw`
      INSERT INTO ssa_scheduling_work_events(branch_id,document_id,version,action,actor_id,actor_name,previous,current,note)
      VALUES (${actor.branchId}::uuid,${item.id}::uuid,${version+1},${cmd.action},${actor.id}::uuid,${actor.name},
        ${JSON.stringify(previous)}::jsonb,${JSON.stringify(current)}::jsonb,${note})`;
    return {version:version+1};
  },{isolationLevel:'ReadCommitted'});
}
