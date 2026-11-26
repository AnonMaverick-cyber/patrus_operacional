import { z } from 'zod';
import { ConflictException } from '@nestjs/common';
import { Actor, authorize, scope } from './access';
import { db, transaction, effectiveNow } from './db';
import { critical, code, audit, stock, obligationMovement, Ledger } from './ledger';
import { ensure, parse, uuid, positive, text } from './validation';
const locations: Record<string, [string | null, string]> = {
  PURCHASE: [null, 'AVAILABLE'],
  RESERVE: ['AVAILABLE', 'RESERVED'],
  UNRESERVE: ['RESERVED', 'AVAILABLE'],
  QUARANTINE: ['AVAILABLE', 'QUARANTINE'],
  MAINTENANCE: ['QUARANTINE', 'MAINTENANCE'],
  REPAIR: ['MAINTENANCE', 'AVAILABLE'],
  QUALITY_RELEASE: ['QUARANTINE', 'AVAILABLE'],
  DAMAGE: ['QUARANTINE', 'DAMAGED'],
  DISCARD: ['DAMAGED', 'DISCARDED'],
};
export class Operations {
  async edit(actor: Actor, kind: string, id: string, input: any, key: string) {
    ensure(['dispatches', 'transfers'].includes(kind), 'Documento inválido.');
    authorize(actor, kind, 'edit');
    const data = parse(
      z.object({
        version: z.number().int().positive(),
        dueDate: z.coerce.date(),
        notes: text,
        checker: text.min(2),
        document: text.optional(),
        route: text.optional(),
        reason: text.min(10),
      }),
      input,
    );
    return critical(actor, key, { action: 'editDocument', kind, id, data }, async (tx) => {
      const model = kind === 'dispatches' ? tx.dispatch : tx.transfer;
      const doc: any = await (model as any).findUniqueOrThrow({ where: { id } });
      scope(actor, doc.branchId || doc.originId);
      ensure(
        !['REVERSED', 'CANCELLED'].includes(doc.status),
        'Documento encerrado por estorno ou cancelamento.',
      );
      if (doc.version !== data.version)
        throw new ConflictException('Documento foi alterado. Atualize a tela.');
      ensure(data.dueDate >= doc.date, 'Prazo anterior à saída.');
      const { version, reason, document, route, ...changes } = data;
      const after = await (model as any).update({
        where: { id, version },
        data: {
          ...changes,
          ...(kind === 'dispatches' ? { document: document || '', route: route || '' } : {}),
          version: { increment: 1 },
        },
      });
      await tx.obligation.updateMany({
        where: { documentId: id },
        data: { dueDate: data.dueDate, version: { increment: 1 } },
      });
      await audit(tx, actor, 'EDIT_METADATA', kind, id, after, doc, reason);
      return after;
    });
  }
  async cancel(actor: Actor, kind: string, id: string, note: string, key: string) {
    authorize(actor, kind, 'cancel');
    authorize(actor, 'stock', 'reverse');
    return critical(actor, key, { action: 'cancelDocument', kind, id, note }, async (tx) => {
      await new Ledger().reverse(actor, id, note, `${key}-inverse`);
      const model = kind === 'dispatches' ? tx.dispatch : tx.transfer;
      const doc = await (model as any).update({
        where: { id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
      await audit(tx, actor, 'CANCEL', kind, id, { status: 'CANCELLED' }, undefined, note);
      return doc;
    });
  }
  async stockRequest(actor: Actor, input: any, key: string) {
    authorize(actor, 'stock', 'adjust');
    const data = parse(
      z.object({
        kind: z.enum(Object.keys(locations) as [string, ...string[]]),
        palletTypeId: uuid,
        quantity: positive,
        reason: text.min(10),
      }),
      input,
    );
    return critical(actor, key, { action: 'stockAction', data }, async (tx) => {
      const [fromLocation, toLocation] = locations[data.kind];
      const row = await tx.stockAction.create({
        data: {
          ...data,
          branchId: actor.branchId,
          code: await code(tx, actor.branchId, 'MOV'),
          fromLocation,
          toLocation,
          userId: actor.id,
        },
      });
      await audit(tx, actor, 'REQUEST', 'stock', row.id, row);
      return row;
    });
  }
  async stockApprove(actor: Actor, id: string, approved: boolean, key: string) {
    authorize(actor, 'stock', 'approve');
    return critical(actor, key, { action: 'approveStockAction', id, approved }, async (tx) => {
      const action = await tx.stockAction.findUniqueOrThrow({ where: { id } });
      scope(actor, action.branchId);
      ensure(action.status === 'PENDING', 'Solicitação já tratada.');
      ensure(
        action.userId !== actor.id || actor.role === 'SUPERADMIN',
        'A aprovação exige outro responsável.',
      );
      if (approved) {
        if (action.fromLocation)
          await stock(
            tx,
            actor,
            action.branchId,
            action.palletTypeId,
            action.fromLocation,
            -action.quantity,
            action.kind,
            id,
            action.reason,
          );
        await stock(
          tx,
          actor,
          action.branchId,
          action.palletTypeId,
          action.toLocation,
          action.quantity,
          action.kind,
          id,
          action.reason,
        );
      }
      const row = await tx.stockAction.update({
        where: { id },
        data: {
          status: approved ? 'APPROVED' : 'REJECTED',
          approvedBy: actor.id,
          approvedAt: effectiveNow(),
        },
      });
      await audit(tx, actor, approved ? 'APPROVE' : 'REJECT', 'stock', id, row, action);
      return row;
    });
  }
  async liabilityRequest(actor: Actor, input: any, key: string) {
    authorize(actor, 'stock', 'adjust');
    const data = parse(
      z.object({ obligationId: uuid, quantity: positive, reason: text.min(10) }),
      input,
    );
    return critical(actor, key, { action: 'liabilityAdjustment', data }, async (tx) => {
      const o = await tx.obligation.findUniqueOrThrow({ where: { id: data.obligationId } });
      scope(actor, o.branchId);
      ensure(data.quantity <= o.confirmed - o.settled, 'Quantidade excede a pendência.');
      const row = await tx.liabilityAdjustment.create({
        data: { ...data, branchId: actor.branchId, userId: actor.id },
      });
      await audit(tx, actor, 'LIABILITY_ADJUSTMENT_REQUEST', 'stock', row.id, row);
      return row;
    });
  }
  async liabilityApprove(actor: Actor, id: string, approved: boolean, key: string) {
    authorize(actor, 'stock', 'approve');
    return critical(actor, key, { action: 'approveLiability', id, approved }, async (tx) => {
      const a = await tx.liabilityAdjustment.findUniqueOrThrow({ where: { id } });
      scope(actor, a.branchId);
      ensure(a.status === 'PENDING', 'Solicitação já tratada.');
      ensure(
        a.userId !== actor.id || actor.role === 'SUPERADMIN',
        'A aprovação exige outro responsável.',
      );
      if (approved) {
        const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
        const reserved = await tx.returnAllocation.findMany({
          where: {
            obligationId: o.id,
            returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } },
          },
        });
        ensure(
          a.quantity <=
            o.confirmed - o.settled - reserved.reduce((s, r) => s + r.good + r.damaged, 0),
          'Saldo reservado ou insuficiente.',
        );
        await tx.obligation.update({
          where: { id: o.id },
          data: { qualityPending: { decrement: Math.min(o.qualityPending, a.quantity) } },
        });
        await obligationMovement(
          tx,
          actor,
          o,
          0,
          a.quantity,
          id,
          'AUTHORIZED_ADJUSTMENT',
          a.reason,
        );
        await new Ledger().closeDocument(tx, o.documentId, o.kind);
      }
      const row = await tx.liabilityAdjustment.update({
        where: { id },
        data: {
          status: approved ? 'APPROVED' : 'REJECTED',
          approvedBy: actor.id,
          approvedAt: effectiveNow(),
        },
      });
      await audit(
        tx,
        actor,
        approved ? 'LIABILITY_APPROVED' : 'LIABILITY_REJECTED',
        'stock',
        id,
        row,
        a,
      );
      return row;
    });
  }
  async maintenance(actor: Actor, input: any, key: string) {
    authorize(actor, 'jacks', 'create');
    const data = parse(
      z.object({
        jackId: uuid,
        dueDate: z.coerce.date(),
        responsible: text.min(2),
        kind: z.enum(['PREVENTIVE', 'CORRECTIVE']).default('PREVENTIVE'),
        intervalDays: z.number().int().min(0).max(3650).default(0),
        notes: text.default(''),
      }),
      input,
    );
    return critical(actor, key, { action: 'maintenance', data }, async (tx) => {
      const jack = await tx.palletJack.findUniqueOrThrow({ where: { id: data.jackId } });
      scope(actor, jack.branchId);
      ensure(jack.status !== 'RETIRED', 'Equipamento baixado.');
      const row = await tx.maintenance.create({
        data: {
          ...data,
          branchId: actor.branchId,
          userId: actor.id,
          code: await code(tx, actor.branchId, 'MAN'),
        },
      });
      await tx.palletJack.update({
        where: { id: jack.id },
        data: { maintenanceDue: data.dueDate, version: { increment: 1 } },
      });
      await audit(tx, actor, 'MAINTENANCE_SCHEDULE', 'jacks', row.id, row);
      return row;
    });
  }
  async maintenanceUpdate(actor: Actor, id: string, input: any, key: string) {
    authorize(actor, 'jacks', 'create');
    const data = parse(
      z.object({
        version: z.number().int(),
        status: z.enum(['IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED', 'CANCELLED']),
        resolution: text.min(5),
        checklist: z.object({
          wheels: z.boolean(),
          forks: z.boolean(),
          hydraulics: z.boolean(),
          clean: z.boolean(),
        }),
      }),
      input,
    );
    if (['COMPLETED', 'CANCELLED'].includes(data.status)) authorize(actor, 'jacks', 'approve');
    return critical(actor, key, { action: 'maintenanceUpdate', id, data }, async (tx) => {
      const m = await tx.maintenance.findUniqueOrThrow({ where: { id }, include: { jack: true } });
      scope(actor, m.branchId);
      ensure(!['COMPLETED', 'CANCELLED'].includes(m.status), 'Manutenção já encerrada.');
      if (m.version !== data.version)
        throw new ConflictException('Ordem alterada por outro usuário.');
      if (data.status === 'COMPLETED')
        ensure(
          Object.values(data.checklist).every(Boolean),
          'O equipamento só pode ser liberado com checklist aprovado.',
        );
      ensure(
        !['IN_USE', 'TRANSFER', 'RETIRED'].includes(m.jack.status),
        'Conclua a utilização ou transferência do equipamento antes da manutenção.',
      );
      let nextDue: Date | null = null;
      if (data.status === 'COMPLETED' && m.intervalDays > 0) {
        nextDue = new Date(+effectiveNow() + m.intervalDays * 86400000);
        await tx.maintenance.create({
          data: {
            jackId: m.jackId,
            branchId: m.branchId,
            code: await code(tx, m.branchId, 'MAN'),
            kind: m.kind,
            responsible: m.responsible,
            dueDate: nextDue,
            intervalDays: m.intervalDays,
            notes: 'Recorrência da ordem ' + m.code,
            userId: actor.id,
          },
        });
      }
      const row = await tx.maintenance.update({
        where: { id, version: data.version },
        data: {
          ...data,
          version: { increment: 1 },
          completedAt: data.status === 'COMPLETED' ? effectiveNow() : null,
          completedBy: data.status === 'COMPLETED' ? actor.id : null,
          startedAt: m.startedAt || effectiveNow(),
        },
      });
      await tx.palletJack.update({
        where: { id: m.jackId },
        data: {
          status:
            data.status === 'COMPLETED'
              ? 'AVAILABLE'
              : data.status === 'CANCELLED'
                ? m.jack.status
                : data.status === 'WAITING_PARTS'
                  ? 'WAITING_PARTS'
                  : 'MAINTENANCE',
          maintenanceDue: ['COMPLETED', 'CANCELLED'].includes(data.status)
            ? (
                await tx.maintenance.findFirst({
                  where: { jackId: m.jackId, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
                  orderBy: { dueDate: 'asc' },
                })
              )?.dueDate || null
            : m.dueDate,
          version: { increment: 1 },
        },
      });
      await tx.jackMovement.create({
        data: {
          jackId: m.jackId,
          branchId: m.branchId,
          kind: 'MAINTENANCE_' + data.status,
          responsible: m.responsible,
          location: m.jack.location,
          checklist: data.checklist,
          notes: data.resolution,
          userId: actor.id,
        },
      });
      await audit(tx, actor, 'MAINTENANCE_' + data.status, 'jacks', id, row, m, data.resolution);
      return row;
    });
  }
}
