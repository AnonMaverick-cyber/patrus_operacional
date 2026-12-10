import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authorize, can, type Actor } from '../access';
import { db, type Tx } from '../db';
import { ensure, parse } from '../validation';

import { allowsStatus, statusCatalog } from './scheduling-status';
const reasons = ['Volume não localizado', 'Documento não localizado', 'Divergência de identificação', 'Outro'] as const;
const version = z.number().int().nonnegative().max(2147483646);
const note = z.string().trim().min(1).max(2000);
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('claim'), version }),
  z.strictObject({ action: z.literal('release'), version }),
  z.strictObject({ action: z.literal('transfer'), version, targetId: z.uuid(), note }),
  z.strictObject({ action: z.literal('status'), version, status: z.string().min(1).max(100), note: note.optional(), reason: z.enum(reasons).optional() }),
  z.strictObject({ action: z.literal('clear'), version }),
  z.strictObject({ action: z.literal('comment'), version, note }),
]);

type Work = { ownerId: string | null; ownerName: string | null; status: string | null; reason: string | null };
type DocumentWork = Work & { version: number; eligible: boolean };
type WorkAction = z.infer<typeof command>['action'];
type HistoryItem = { version: number; action: WorkAction; actorName: string; createdAt: Date;
  previous: Work; current: Work; note: string | null };

function permittedActions(actor: Actor, work: DocumentWork, terminal: boolean) {
  const treat = can(actor, 'operational', 'treat');
  const supervisor = treat && can(actor, 'operational', 'approve');
  const own = work.ownerId === actor.id;
  return {
    claim: treat && work.eligible && !work.ownerId && !terminal,
    release: treat && own,
    transfer: supervisor && !!work.ownerId && work.eligible,
    status: treat && (own || supervisor) && work.eligible,
    clear: treat && (own || supervisor) && work.status !== null,
    comment: treat,
  };
}

async function loadWork(tx: Tx, branch: string, id: string, lock: boolean): Promise<DocumentWork> {
  // Serialize on the source document even before the first manual operation creates a work row.
  const [document] = await tx.$queryRaw<{ eligible: boolean }[]>(Prisma.sql`
    SELECT (d.active AND NOT d.missing AND NOT d.historical_only) AS eligible
    FROM logistics_documents d WHERE d.branch_id=${branch}::uuid AND d.id=${id}::uuid
    ${lock ? Prisma.sql`FOR UPDATE OF d` : Prisma.empty}`);
  if (!document) throw new NotFoundException('Documento não encontrado nesta filial.');
  const [state] = await tx.$queryRaw<(Work & {version: number})[]>`
    SELECT w.version, w.owner_id AS "ownerId", u.name AS "ownerName", w.status, w.reason
    FROM ssa_scheduling_work w LEFT JOIN users u ON u.id=w.owner_id
    WHERE w.branch_id=${branch}::uuid AND w.document_id=${id}::uuid`;
  return { ...document, ...(state ?? { version: 0, ownerId: null, ownerName: null, status: null, reason: null }) };
}

export async function readSchedulingWork(actor: Actor, documentId: string, before?: string) {
  authorize(actor, 'operational');
  const id = parse(z.uuid(), documentId);
  const cursor = before === undefined ? null : parse(z.coerce.number().int().positive().max(2147483647), before);
  return db.$transaction(async tx => {
    const work = await loadWork(tx, actor.branchId, id, false);
    const catalog = await statusCatalog(tx, actor.branchId);
    const current = catalog.find(s => s.key === work.status);
    const statusOptions = catalog.filter(s => allowsStatus(s, work.status));
    const history = await tx.$queryRaw<HistoryItem[]>`
      SELECT version, action, actor_name AS "actorName", created_at AS "createdAt", previous, current, note
      FROM ssa_scheduling_work_events WHERE branch_id=${actor.branchId}::uuid AND document_id=${id}::uuid
      AND (${cursor}::int IS NULL OR version < ${cursor}::int) ORDER BY version DESC LIMIT 26`;
    const rows = history.slice(0, 25);
    return { ...work, statusLabel: current?.label, actions: permittedActions(actor, work, !!current?.terminal),
      statusOptions, statuses: statusOptions.map(s => s.key), reasons, history: rows,
      nextBefore: history.length > rows.length ? rows[rows.length - 1].version : null };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function changeSchedulingWork(actor: Actor, documentId: string, body: unknown) {
  authorize(actor, 'operational');
  authorize(actor, 'operational', 'treat');
  const id = parse(z.uuid(), documentId);
  const change = parse(command, body);
  if (change.action === 'transfer') authorize(actor, 'operational', 'approve');
  if (change.action === 'status')
    ensure((change.status === 'Não localizado') === !!change.reason, 'Informe o motivo apenas para o status Não localizado.');

  return db.$transaction(async tx => {
    const { eligible, version, ...previous } = await loadWork(tx, actor.branchId, id, true);
    if (change.action === 'claim' && previous.ownerId)
      throw new ConflictException('Este documento já possui responsável. Atualize a tratativa.');
    if (version !== change.version)
      throw new ConflictException('A tratativa mudou. Confira os dados atuais antes de tentar novamente.');
    const catalog = await statusCatalog(tx, actor.branchId, true);
    const previousStatus = catalog.find(s => s.key === previous.status);
    if (change.action === 'claim' && previousStatus?.terminal)
      throw new ConflictException('A tratativa está em um status terminal.');
    if (!permittedActions(actor, { eligible, version, ...previous }, !!previousStatus?.terminal)[change.action])
      throw new ForbiddenException('Esta ação está indisponível para o documento ou responsável atual.');

    const current = { ...previous };
    switch (change.action) {
      case 'claim':
        current.ownerId = actor.id;
        current.ownerName = actor.name;
        break;
      case 'release':
        current.ownerId = current.ownerName = null;
        break;
      case 'transfer': {
        ensure(change.targetId !== current.ownerId, 'Selecione outro responsável.');
        const target = await tx.user.findFirst({
          where: { id: change.targetId, active: true, pendingApproval: false,
            OR: [{ branchId: actor.branchId }, { branches: { some: { branchId: actor.branchId } } }] },
          select: { id: true, name: true, email: true, branchId: true, role: true, permissions: true, mustChangePassword: true },
        });
        ensure(target && can(target, 'operational') && can(target, 'operational', 'treat'),
          'Responsável indisponível para tratativas nesta filial.');
        current.ownerId = target.id;
        current.ownerName = target.name;
        break;
      }
      case 'status': {
        const target = catalog.find(s => s.key === change.status);
        ensure(target && allowsStatus(target, previous.status), 'Transição de status indisponível.');
        ensure(!target.justification || change.note, 'Informe a justificativa da mudança.');
        current.status = change.status;
        current.reason = change.reason ?? null;
        ensure(current.status !== previous.status || current.reason !== previous.reason, 'O status informado já está registrado.');
        break;
      }
      case 'clear':
        current.status = current.reason = null;
        break;
    }

    await tx.$executeRaw`
      INSERT INTO ssa_scheduling_work (branch_id, document_id, owner_id, status, reason, version)
      VALUES (${actor.branchId}::uuid, ${id}::uuid, ${current.ownerId}::uuid, ${current.status}, ${current.reason}, ${version+1})
      ON CONFLICT (branch_id, document_id) DO UPDATE SET owner_id=excluded.owner_id,
        status=excluded.status, reason=excluded.reason, version=excluded.version`;
    await tx.$executeRaw`
      INSERT INTO ssa_scheduling_work_events (branch_id, document_id, version, action, actor_id, actor_name, previous, current, note)
      VALUES (${actor.branchId}::uuid, ${id}::uuid, ${version+1}, ${change.action}, ${actor.id}::uuid, ${actor.name},
        ${JSON.stringify({...previous, statusLabel:previousStatus?.label})}::jsonb, ${JSON.stringify({...current, statusLabel:catalog.find(s => s.key === current.status)?.label})}::jsonb, ${'note' in change ? change.note : null})`;
    if (change.action === 'transfer') {
      await tx.notification.create({ data: {
        userId: change.targetId, branchId: actor.branchId,
        key: `scheduling-work:${actor.branchId}:${id}:${version + 1}`,
        title: 'Tratativa transferida para você',
        message: `${actor.name} transferiu a tratativa para você. Motivo: ${change.note}`,
        link: '/operacional/agendamento/documentos',
      } });
    }
    return { documentId: id, version: version+1 };
  }, { isolationLevel: 'ReadCommitted' });
}
