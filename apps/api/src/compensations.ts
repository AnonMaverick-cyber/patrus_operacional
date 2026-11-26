import { z } from 'zod';
import { Actor, authorize, scope } from './access';
import { Ledger, critical, audit, obligationMovement } from './ledger';
import { ensure, parse, uuid, positive, text } from './validation';
export class Compensations {
  async request(actor: Actor, input: any, key: string) {
    authorize(actor, 'transfers', 'adjust');
    const data = parse(
      z.object({
        counterpartyId: uuid,
        palletTypeId: uuid,
        quantity: positive,
        note: text.min(10),
      }),
      input,
    );
    ensure(data.counterpartyId !== actor.branchId, 'Selecione outra filial.');
    return critical(actor, key, { action: 'compensationRequest', data }, async (tx) => {
      const row = await tx.compensation.create({
        data: { ...data, branchId: actor.branchId, userId: actor.id },
      });
      await audit(tx, actor, 'COMPENSATION_REQUEST', 'transfers', row.id, row);
      return row;
    });
  }
  async approve(actor: Actor, id: string, approved: boolean, key: string) {
    authorize(actor, 'transfers', 'approve');
    return critical(actor, key, { action: 'compensationApprove', id, approved }, async (tx) => {
      const c = await tx.compensation.findUniqueOrThrow({ where: { id } });
      scope(actor, c.branchId);
      ensure(c.status === 'PENDING', 'Solicitação já tratada.');
      ensure(
        c.userId !== actor.id || actor.role === 'SUPERADMIN',
        'A aprovação exige outro responsável.',
      );
      if (approved) {
        for (const [branchId, counterpartyId] of [
          [c.branchId, c.counterpartyId],
          [c.counterpartyId, c.branchId],
        ]) {
          const obs = await tx.obligation.findMany({
            where: {
              branchId,
              counterpartyId,
              kind: 'BRANCH',
              palletTypeId: c.palletTypeId,
              status: { not: 'REVERSED' },
            },
            orderBy: { createdAt: 'asc' },
          });
          let remaining = c.quantity;
          for (const o of obs) {
            const reservations = await tx.returnAllocation.findMany({
              where: {
                obligationId: o.id,
                returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } },
              },
            });
            const reserved = reservations.reduce((s, a) => s + a.good + a.damaged, 0);
            const amount = Math.min(remaining, o.confirmed - o.settled - reserved);
            if (amount <= 0) continue;
            await tx.obligation.update({
              where: { id: o.id },
              data: { qualityPending: { decrement: Math.min(o.qualityPending, amount) } },
            });
            await obligationMovement(tx, actor, o, 0, amount, c.id, 'COMPENSATION', c.note);
            remaining -= amount;
            await new Ledger().closeDocument(tx, o.documentId, o.kind);
          }
          ensure(
            remaining === 0,
            'Saldos brutos insuficientes em um dos sentidos. A compensação não foi aplicada.',
          );
        }
      }
      const updated = await tx.compensation.update({
        where: { id },
        data: {
          status: approved ? 'APPROVED' : 'REJECTED',
          approvedBy: actor.id,
          approvedAt: new Date(),
        },
      });
      await audit(
        tx,
        actor,
        approved ? 'COMPENSATION_APPROVED' : 'COMPENSATION_REJECTED',
        'transfers',
        id,
        updated,
        c,
      );
      return updated;
    });
  }
}
