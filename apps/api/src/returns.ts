import { Actor, authorize, scope, can } from './access';
import { Tx, effectiveNow } from './db';
import { critical, code, audit, stock, obligationMovement, Ledger } from './ledger';
import { ensure, parse, returnSchema } from './validation';

export class ReturnWorkflow {
  async create(actor: Actor, input: any, key: string) {
    authorize(actor, 'returns', 'create');
    const data = parse(returnSchema, input);
    const outbound = data.direction === 'OUTBOUND';
    ensure(
      !outbound || data.kind === 'BRANCH',
      'Devolução de motorista é sempre recebida na filial.',
    );
    const creditorId = outbound ? data.counterpartyId : actor.branchId;
    const senderId =
      data.kind === 'BRANCH' ? (outbound ? actor.branchId : data.counterpartyId) : null;
    ensure(
      !data.creditorId || data.creditorId === creditorId,
      'Filial credora incompatível com a operação.',
    );
    ensure(
      new Set(data.allocations.map((a) => a.obligationId)).size === data.allocations.length,
      'Distribuição duplicada.',
    );
    ensure(
      data.allocations.every((a) => a.good + a.damaged > 0),
      'Informe quantidade em cada documento selecionado.',
    );
    if (data.kind === 'BRANCH') ensure(data.rps?.trim(), 'Informe a RPS de retorno.');
    if (data.manual) authorize(actor, 'returns', 'approve');
    if (outbound && !data.inTransit && !data.planned) {
      authorize(actor, 'returns', 'approve');
      ensure(
        data.source.trim().length >= 5,
        'Informe a comprovação de recebimento pela filial credora.',
      );
    }
    return critical(actor, key, { action: 'return', data }, async (tx) => {
      const obs = await tx.obligation.findMany({
        where: { id: { in: data.allocations.map((a) => a.obligationId) } },
      });
      ensure(obs.length === data.allocations.length, 'Documento vinculado não encontrado.');
      for (const o of obs) {
        ensure(
          o.branchId === creditorId &&
            o.counterpartyId === (senderId || data.counterpartyId) &&
            o.kind === data.kind,
          'Documentos e responsável incompatíveis com a devolução.',
        );
      }
      const totals = new Map<string, number>();
      for (const a of data.allocations) {
        const o = obs.find((o) => o.id === a.obligationId)!;
        const reservations = await tx.returnAllocation.findMany({
          where: {
            obligationId: o.id,
            returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } },
          },
        });
        const free =
          o.confirmed - o.settled - reservations.reduce((s, r) => s + r.good + r.damaged, 0);
        ensure(
          a.good + a.damaged <= free,
          'Quantidade superior ao saldo livre. Há retornos reservados ou a quantidade excede a pendência.',
        );
        totals.set(o.palletTypeId, (totals.get(o.palletTypeId) || 0) + a.good + a.damaged);
      }
      if (!data.manual) {
        for (const [palletTypeId, total] of totals) {
          const pending = await tx.obligation.findMany({
            where: {
              branchId: creditorId,
              counterpartyId: senderId || data.counterpartyId,
              kind: data.kind,
              palletTypeId,
              status: { not: 'REVERSED' },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          });
          let remaining = total;
          for (const o of pending) {
            const reservations = await tx.returnAllocation.findMany({
              where: {
                obligationId: o.id,
                returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } },
              },
            });
            const free =
              o.confirmed - o.settled - reservations.reduce((s, a) => s + a.good + a.damaged, 0);
            const expected = Math.min(Math.max(0, free), remaining);
            remaining -= expected;
            const actual = data.allocations.find((a) => a.obligationId === o.id);
            ensure(
              (actual ? actual.good + actual.damaged : 0) === expected,
              'A distribuição deve respeitar FIFO. Um supervisor pode autorizar a seleção manual.',
            );
          }
        }
      }
      const { allocations, inTransit, planned, manual, creditorId: unused, ...header } = data;
      const status = planned ? 'PLANNED' : inTransit ? 'IN_TRANSIT' : 'RECEIVED';
      const doc = await tx.returnDocument.create({
        data: {
          ...header,
          creditorId,
          senderId,
          branchId: actor.branchId,
          rps: header.rps || null,
          code: await code(tx, actor.branchId, 'RET'),
          status,
          userId: actor.id,
          receivedAt: status === 'RECEIVED' ? effectiveNow() : null,
          allocations: { create: allocations },
        },
        include: { allocations: true },
      });
      if (outbound && status !== 'PLANNED') await this.depart(tx, actor, doc);
      if (status === 'RECEIVED')
        await this.apply(tx, actor, { ...doc, departureApplied: outbound });
      await audit(
        tx,
        actor,
        status === 'RECEIVED' ? 'RETURN_RECEIVE' : 'RETURN_SCHEDULE',
        'returns',
        doc.id,
        { ...doc, manualDistribution: manual },
      );
      return doc;
    });
  }
  async depart(tx: Tx, actor: Actor, doc: any) {
    ensure(doc.senderId, 'Filial remetente não informada.');
    for (const a of doc.allocations) {
      const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
      const quantity = a.good + a.damaged;
      await stock(
        tx,
        actor,
        doc.senderId,
        o.palletTypeId,
        'AVAILABLE',
        -quantity,
        'RETURN_DISPATCH',
        doc.id,
      );
      await stock(
        tx,
        actor,
        doc.senderId,
        o.palletTypeId,
        'RETURN_TRANSIT',
        quantity,
        'RETURN_DISPATCH',
        doc.id,
      );
    }
    await tx.returnDocument.update({
      where: { id: doc.id },
      data: { departureApplied: true, dispatchedAt: effectiveNow(), version: { increment: 1 } },
    });
  }
  async dispatch(actor: Actor, id: string, key: string) {
    authorize(actor, 'returns', 'create');
    return critical(actor, key, { action: 'returnDispatch', id }, async (tx) => {
      const doc = await tx.returnDocument.findUniqueOrThrow({
        where: { id },
        include: { allocations: true },
      });
      scope(actor, doc.branchId);
      ensure(doc.status === 'PLANNED', 'Retorno não está em planejamento.');
      if (doc.direction === 'OUTBOUND') await this.depart(tx, actor, doc);
      await tx.returnDocument.update({
        where: { id },
        data: { status: 'IN_TRANSIT', dispatchedAt: effectiveNow(), version: { increment: 1 } },
      });
      await audit(tx, actor, 'RETURN_DISPATCH', 'returns', id);
      return { id };
    });
  }
  async confirm(actor: Actor, id: string, input: any, key: string) {
    authorize(actor, 'returns', 'create');
    ensure(
      typeof input?.source === 'string' && input.source.trim().length >= 5,
      'Informe a origem da confirmação física.',
    );
    return critical(actor, key, { action: 'confirmReturn', id, input }, async (tx) => {
      const doc = await tx.returnDocument.findUniqueOrThrow({
        where: { id },
        include: { allocations: true },
      });
      ensure(
        doc.branchId === actor.branchId ||
          doc.creditorId === actor.branchId ||
          actor.role === 'SUPERADMIN',
        'Retorno de outra filial.',
      );
      if (doc.creditorId && doc.creditorId !== actor.branchId)
        authorize(actor, 'returns', 'approve');
      ensure(doc.status === 'IN_TRANSIT', 'Devolução já conferida ou ainda não expedida.');
      await this.apply(tx, actor, doc);
      await tx.returnDocument.update({
        where: { id },
        data: {
          status: 'RECEIVED',
          receivedAt: effectiveNow(),
          source: input.source,
          version: { increment: 1 },
        },
      });
      await audit(tx, actor, 'RETURN_RECEIVE', 'returns', id, { source: input.source });
      return { id };
    });
  }
  async apply(tx: Tx, actor: Actor, doc: any) {
    const policy: any = (await tx.setting.findUnique({ where: { key: 'policy' } }))?.value || {};
    for (const a of doc.allocations) {
      const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
      const physical = a.good + a.damaged;
      ensure(physical <= o.confirmed - o.settled, 'Saldo insuficiente para esta baixa.');
      const replacement = Math.min(o.qualityPending, a.good),
        fromOriginal = physical - replacement;
      ensure(
        fromOriginal <= o.confirmed - o.settled - o.qualityPending,
        'A reposição de qualidade deve ser entregue em boas condições.',
      );
      const settled = a.good + (policy.settleDamaged !== false ? a.damaged : 0),
        qualityDelta = (policy.settleDamaged === false ? a.damaged : 0) - replacement;
      await stock(
        tx,
        actor,
        o.branchId,
        o.palletTypeId,
        o.kind === 'DRIVER' ? 'DRIVER' : 'EXTERNAL',
        -fromOriginal,
        'RETURN',
        doc.id,
      );
      if (o.kind === 'BRANCH')
        await stock(
          tx,
          actor,
          o.counterpartyId,
          o.palletTypeId,
          doc.departureApplied ? 'RETURN_TRANSIT' : 'AVAILABLE',
          -physical,
          'RETURN',
          doc.id,
        );
      await stock(tx, actor, o.branchId, o.palletTypeId, 'AVAILABLE', a.good, 'RETURN', doc.id);
      await stock(tx, actor, o.branchId, o.palletTypeId, 'QUARANTINE', a.damaged, 'RETURN', doc.id);
      await tx.obligation.update({
        where: { id: o.id },
        data: { qualityPending: { increment: qualityDelta } },
      });
      await obligationMovement(
        tx,
        actor,
        o,
        0,
        settled,
        doc.id,
        'RETURN',
        a.damaged ? 'Recebimento com danificados.' : '',
      );
      await tx.returnAllocation.update({ where: { id: a.id }, data: { settled, qualityDelta } });
      await tx.obligation.update({
        where: { id: o.id },
        data: { status: o.confirmed === o.settled + settled && !o.awaiting ? 'CLOSED' : 'PARTIAL' },
      });
      await new Ledger().closeDocument(tx, o.documentId, o.kind);
    }
  }
  async cancel(actor: Actor, id: string, note: string, key: string) {
    authorize(actor, 'returns', 'cancel');
    ensure(note?.trim().length >= 10, 'Justifique o cancelamento.');
    return critical(actor, key, { action: 'cancelReturn', id, note }, async (tx) => {
      const doc = await tx.returnDocument.findUniqueOrThrow({
        where: { id },
        include: { allocations: true },
      });
      scope(actor, doc.branchId);
      ensure(['PLANNED', 'IN_TRANSIT'].includes(doc.status), 'Retorno já recebido exige estorno.');
      if (doc.departureApplied) {
        for (const a of doc.allocations) {
          const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
          await stock(
            tx,
            actor,
            doc.senderId!,
            o.palletTypeId,
            'RETURN_TRANSIT',
            -(a.good + a.damaged),
            'CANCEL_RETURN',
            id,
            note,
          );
          await stock(
            tx,
            actor,
            doc.senderId!,
            o.palletTypeId,
            'AVAILABLE',
            a.good + a.damaged,
            'CANCEL_RETURN',
            id,
            note,
          );
        }
      }
      await tx.returnDocument.update({
        where: { id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
      });
      await audit(tx, actor, 'CANCEL', 'returns', id, { status: 'CANCELLED' }, doc, note);
      return { id };
    });
  }
}
