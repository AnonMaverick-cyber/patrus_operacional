import { ForbiddenException, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authorize, type Actor } from '../access';
import { db } from '../db';
import { ensure, parse } from '../validation';
import { queueRelation } from './scheduling-queue';
import { schedulingFilters } from './scheduling-queue-filters';
import { changeSchedulingWork } from './scheduling-work';
import { allowsStatus, statusCatalog, type SchedulingStatusEntry } from './scheduling-status';
import { changeExtra } from './scheduling-bulk-work';

const target = z.strictObject({id:z.uuid().toLowerCase(), version:z.number().int().nonnegative()});
const note = z.string().trim().min(1).max(2000);
const command = z.discriminatedUnion('action', [
  z.strictObject({action:z.literal('clear')}),
  z.strictObject({action:z.literal('status'), status:z.string().trim().min(1).max(100), reason:z.enum(['Volume não localizado','Documento não localizado','Divergência de identificação','Outro']).optional(), note:note.optional()}),
  z.strictObject({action:z.literal('complete'), note:note.optional()}),
  z.strictObject({action:z.literal('reopen'), note:note.optional()}),
  z.strictObject({action:z.literal('restore')}),
  z.strictObject({action:z.literal('support'), targetId:z.uuid(), note}),
  z.strictObject({action:z.literal('priority'), priority:z.enum(['Baixa','Normal','Alta','Crítica'])}),
]);
type Command = z.infer<typeof command>;
const scope = z.discriminatedUnion('kind', [
  z.strictObject({kind:z.literal('selected'), items:z.array(target).min(1).max(5000)}),
  z.strictObject({kind:z.literal('filtered'), filters:z.record(z.string(), z.unknown())}),
]);
type Target = z.infer<typeof target>;
type Item = Target & {number:string|null; issue:string|null};
type Candidate = Target & {number:string|null; status:string|null; reason:string|null; priority:string|null; restorable:boolean; terminal:boolean};
function access(actor:Actor, action?:Command['action']) {
  authorize(actor,'operational');
  authorize(actor,'operational','treat');
  authorize(actor,'operational','approve');
  if (action === 'restore' && !['ADMIN','SUPERADMIN'].includes(actor.role))
    throw new ForbiddenException('A restauração exige perfil administrativo.');
}
function issueFor(row:Candidate, cmd:Command,catalog:SchedulingStatusEntry[]) {
  if (cmd.action === 'reopen' && !row.terminal) return 'A tratativa está aberta.';
  if (cmd.action === 'complete' && row.terminal) return 'A tratativa já foi concluída.';
  if (cmd.action === 'clear' && !row.status) return 'Documento sem status.';
  if (cmd.action === 'restore' && (row.status || !row.restorable)) return 'Nenhum status limpo para restaurar.';
  if (cmd.action === 'priority' && cmd.priority === row.priority) return 'Prioridade já aplicada.';
  if (cmd.action === 'status' && cmd.status === row.status && (cmd.reason ?? null) === row.reason) return 'Status já aplicado.';
  if (cmd.action === 'status' || cmd.action === 'complete' || cmd.action === 'reopen') {
    const key = cmd.action === 'status' ? cmd.status : cmd.action === 'complete' ? 'Resolvido' : 'Pendente';
    const to = catalog.find(entry => entry.key === key);
    if (!to || !allowsStatus(to,row.status)) return 'Transição de status indisponível.';
    if (cmd.action === 'complete' && !to.terminal || cmd.action === 'reopen' && to.terminal) return 'Destino incompatível com a ação.';
    if (to.justification && !cmd.note) return 'Justificativa obrigatória.';
  }
  return null;
}

export async function previewSchedulingBulk(actor:Actor, body:unknown) {
  access(actor);
  const {scope:selection, command:cmd} = parse(z.strictObject({scope,command}), body);
  access(actor, cmd.action);
  if (cmd.action === 'status') ensure((cmd.status === 'Não localizado') === !!cmd.reason, 'Motivo inválido para o status.');
  const selected = selection.kind === 'selected' ? selection.items : null;
  const ids = selected?.map(item => item.id);
  ensure(!ids || new Set(ids).size === ids.length, 'Documento repetido na seleção.');
  const filters = schedulingFilters(actor, selection.kind === 'filtered' ? selection.filters : {programmed:'all'});
  return db.$transaction(async tx => {
    const catalog = await statusCatalog(tx,actor.branchId);
    const relation = await queueRelation(tx, actor, filters);
    const rows = await tx.$queryRaw<Candidate[]>(Prisma.sql`${relation}
      SELECT f.id, f.number, f.version, w.status, w.reason, w.priority, f.terminal,
        EXISTS (SELECT 1 FROM ssa_scheduling_work_events e WHERE e.branch_id=${actor.branchId}::uuid
          AND e.document_id=f.id AND e.action='clear' AND e.previous->>'status' IS NOT NULL) AS restorable
      FROM filtered f LEFT JOIN ssa_scheduling_work w ON w.document_id=f.id AND w.branch_id=${actor.branchId}::uuid
      ${ids ? Prisma.sql`WHERE f.id=ANY(${ids}::uuid[])` : Prisma.empty} ORDER BY f.id`);
    const byId = new Map(rows.map(row => [row.id,row]));
    const items:Item[] = (selected ?? rows).map(({id,version}) => {
      const row = byId.get(id);
      const issue = !row ? 'Documento indisponível nesta filial.' : row.version !== version
        ? 'Versão selecionada desatualizada.' : issueFor(row,cmd,catalog);
      return {id,version,number:row?.number ?? null,issue};
    });
    const eligible = items.filter(item => !item.issue).length;
    await tx.$executeRaw`DELETE FROM ssa_scheduling_bulk_previews WHERE expires_at < now()`;
    const [preview] = await tx.$queryRaw<{id:string}[]>`
      INSERT INTO ssa_scheduling_bulk_previews (branch_id,actor_id,command,items)
      VALUES (${actor.branchId}::uuid,${actor.id}::uuid,${JSON.stringify(cmd)}::jsonb,${JSON.stringify(items)}::jsonb)
      RETURNING id`;
    return {command:cmd,previewId:preview.id, total:items.length, eligible, items};
  },{isolationLevel:'RepeatableRead',timeout:30000});
}

async function apply(actor:Actor, item:Item, cmd:Command) {
  switch (cmd.action) {
    case 'clear': case 'status':
      return changeSchedulingWork(actor,item.id,{...cmd,version:item.version});
    case 'complete': case 'reopen':
      return changeSchedulingWork(actor,item.id,{action:'status',status:cmd.action === 'complete' ? 'Resolvido' : 'Pendente',note:cmd.note,version:item.version});
    default: return changeExtra(actor,item,cmd);
  }
}

export async function confirmSchedulingBulk(actor:Actor, body:unknown) {
  access(actor);
  const {previewId} = parse(z.strictObject({previewId:z.uuid()}),body);
  const [preview] = await db.$queryRaw<{command:Command; items:Item[]}[]>`
    SELECT command,items FROM ssa_scheduling_bulk_previews WHERE id=${previewId}::uuid
    AND actor_id=${actor.id}::uuid AND branch_id=${actor.branchId}::uuid AND expires_at > now()`;
  ensure(preview,'Prévia expirada ou indisponível. Gere uma nova prévia.');
  access(actor,preview.command.action);
  const items = [];
  for (const item of preview.items) {
    if (item.issue) { items.push({...item,outcome:'skipped'}); continue; }
    try {
      const {version} = await apply(actor,item,preview.command);
      items.push({...item,version,outcome:'applied'});
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      items.push({...item,outcome:status === 409 ? 'conflict' : 'failed',
        issue:error instanceof HttpException ? error.message : 'Falha ao atualizar a tratativa.'});
    }
  }
  const applied = items.filter(item => item.outcome === 'applied').length;
  return {total:items.length,applied,failed:items.length-applied,items};
}
