import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authorize, type Actor } from '../access';
import { db, type Tx } from '../db';
import { ensure, parse } from '../validation';

const text = z.string().trim().min(1).max(100).refine(s => !s.includes('\0'));
const edit = z.strictObject({
  key: text.optional(), revision: z.number().int().nonnegative(),
  label: text, active: z.boolean(), terminal: z.boolean(), initial: z.boolean(),
  justification: z.boolean(), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  position: z.number().int().min(0).max(100000), origins: z.array(text),
});
export type SchedulingStatusEntry = z.infer<typeof edit> & {key:string};
const fields = Prisma.sql`key,label,active,terminal,initial,justification,color,position,origins,revision`;

export function statusCatalog(tx: Tx, branch: string, lock = false) {
  return tx.$queryRaw<SchedulingStatusEntry[]>(Prisma.sql`SELECT ${fields} FROM ssa_scheduling_status
    WHERE branch_id=${branch}::uuid ORDER BY position,label ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`);
}
export function allowsStatus(target: SchedulingStatusEntry, from: string | null) {
  return target.active && (from === null ? target.initial :
    target.key === from || !target.origins.length || target.origins.includes(from));
}
export function listSchedulingStatus(actor: Actor) {
  authorize(actor, 'operational');
  return statusCatalog(db, actor.branchId);
}
export async function saveSchedulingStatus(actor: Actor, input: unknown) {
  authorize(actor, 'settings', 'edit');
  const value = parse(edit, input);
  ensure(Boolean(value.key) === (value.revision > 0), 'Revisão de status inválida.');
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ssa-scheduling-status'),hashtext(${actor.branchId}))`;
    const catalog = await statusCatalog(tx, actor.branchId);
    const before = catalog.find(s => s.key === value.key);
    if ((before?.revision ?? 0) !== value.revision) throw new ConflictException('O catálogo mudou. Recarregue a lista.');
    ensure(!catalog.some(s => s.key !== value.key && s.label.toLowerCase() === value.label.toLowerCase()), 'Este rótulo já existe.');
    ensure(value.origins.every(key => catalog.some(s => s.key === key)), 'Status de origem inválido.');
    const after = {...value, key:value.key ?? randomUUID(), revision:value.revision+1};
    await tx.$executeRaw`INSERT INTO ssa_scheduling_status(branch_id,key,label,active,terminal,initial,justification,color,position,origins,revision)
      VALUES (${actor.branchId}::uuid,${after.key},${after.label},${after.active},${after.terminal},${after.initial},
        ${after.justification},${after.color},${after.position},${after.origins}::text[],${after.revision})
      ON CONFLICT(branch_id,key) DO UPDATE SET label=excluded.label, active=excluded.active, terminal=excluded.terminal,
        initial=excluded.initial, justification=excluded.justification, color=excluded.color, position=excluded.position,
        origins=excluded.origins, revision=excluded.revision`;
    await tx.auditLog.create({data:{branchId:actor.branchId,userId:actor.id,module:'scheduling-status',recordId:after.key,
      action:'CONFIGURE', before:before ?? undefined, after:{...after,actorName:actor.name}}});
    return after;
  });
}
export function schedulingStatusHistory(actor: Actor, key: string, before?: string) {
  authorize(actor, 'operational');
  const cursor = before === undefined ? undefined : parse(z.coerce.number().int().positive(), before);
  return db.auditLog.findMany({where:{branchId:actor.branchId,module:'scheduling-status',recordId:parse(text,key),
    ...(cursor && {after:{path:['revision'],lt:cursor}})},orderBy:{createdAt:'desc'},take:26,
    select:{createdAt:true,before:true,after:true}});
}
