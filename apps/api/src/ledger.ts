import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Actor, authorize, scope, can } from './access';
import { db, Tx, transaction, effectiveNow } from './db';
import {
  ensure,
  parse,
  dispatchSchema,
  transferSchema,
  returnSchema,
  validatePlate,
} from './validation';
import { hashToken } from './access';
import { ReturnWorkflow } from './returns';

export async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  module: string,
  recordId: string,
  after?: any,
  before?: any,
  justification = '',
) {
  await tx.auditLog.create({
    data: {
      branchId: actor.branchId,
      userId: actor.id,
      action,
      module,
      recordId,
      after: after ? JSON.parse(JSON.stringify(after)) : undefined,
      before: before ? JSON.parse(JSON.stringify(before)) : undefined,
      justification,
    },
  });
}
export async function code(tx: Tx, branchId: string, prefix: string) {
  const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId } });
  const year = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'America/Bahia' }).format(
    new Date(),
  );
  const key = `${branch.code}-${prefix}-${year}`;
  const seq = await tx.sequence.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${key}-${String(seq.value).padStart(6, '0')}`;
}
export async function stock(
  tx: Tx,
  actor: Actor,
  branchId: string,
  palletTypeId: string,
  location: string,
  quantity: number,
  kind: string,
  operationId: string,
  note = '',
) {
  if (quantity === 0) return;
  ensure(Number.isSafeInteger(quantity), 'Quantidade deve ser inteira.');
  const where = { branchId_palletTypeId_location: { branchId, palletTypeId, location } };
  await tx.stockBalance.upsert({
    where,
    create: { branchId, palletTypeId, location, quantity: 0 },
    update: {},
  });
  if (quantity < 0) {
    const at = effectiveNow();
    if (+at < Date.now() - 60000) {
      const earlier = await tx.stockMovement.aggregate({
        where: { branchId, palletTypeId, location, effectiveAt: { lte: at } },
        _sum: { quantity: true },
      });
      let running = (earlier._sum.quantity || 0) + quantity;
      ensure(
        running >= 0,
        'Estoque histórico insuficiente. Informe uma entrada inicial anterior à movimentação.',
      );
      const later = await tx.stockMovement.findMany({
        where: { branchId, palletTypeId, location, effectiveAt: { gt: at } },
        orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const move of later) {
        running += move.quantity;
        ensure(running >= 0, 'A movimentação retroativa deixaria um saldo histórico negativo.');
      }
    }
    const changed = await tx.stockBalance.updateMany({
      where: { branchId, palletTypeId, location, quantity: { gte: -quantity } },
      data: { quantity: { increment: quantity }, version: { increment: 1 } },
    });
    ensure(changed.count === 1, 'Estoque insuficiente para confirmar esta movimentação.');
  } else
    await tx.stockBalance.update({
      where,
      data: { quantity: { increment: quantity }, version: { increment: 1 } },
    });
  await tx.stockMovement.create({
    data: {
      branchId,
      palletTypeId,
      location,
      quantity,
      kind,
      operationId,
      userId: actor.id,
      note,
      effectiveAt: effectiveNow(),
    },
  });
}
export async function obligationMovement(
  tx: Tx,
  actor: Actor,
  o: any,
  confirmedDelta: number,
  settledDelta: number,
  operationId: string,
  kind: string,
  note = '',
  awaitingDelta = 0,
) {
  const updated = await tx.obligation.updateMany({
    where: { id: o.id, version: o.version },
    data: {
      confirmed: { increment: confirmedDelta },
      settled: { increment: settledDelta },
      awaiting: { increment: awaitingDelta },
      version: { increment: 1 },
    },
  });
  ensure(updated.count === 1, 'O saldo foi atualizado por outro usuário. Tente novamente.');
  await tx.obligationMovement.create({
    data: {
      obligationId: o.id,
      branchId: o.branchId,
      confirmedDelta,
      settledDelta,
      awaitingDelta,
      effectiveAt: effectiveNow(),
      operationId,
      kind,
      note,
      userId: actor.id,
    },
  });
}
export async function notify(
  tx: Tx,
  actor: Actor,
  key: string,
  title: string,
  message: string,
  link: string,
) {
  const users = await tx.user.findMany({
    where: {
      active: true,
      OR: [
        { branchId: actor.branchId },
        { branches: { some: { branchId: actor.branchId } } },
        { role: 'SUPERADMIN' },
      ],
    },
  });
  const kind = link.includes('transfers') ? 'transfer' : key.split(':')[0];
  const module = link.includes('transfers')
    ? 'transfers'
    : link.includes('stock')
      ? 'stock'
      : 'returns';
  for (const user of users) {
    const pref: any = user.preferences || {};
    if (
      pref.notifications?.enabled === false ||
      (pref.notifications?.kinds && !pref.notifications.kinds.includes(kind)) ||
      !can(user, module)
    )
      continue;
    await tx.notification.upsert({
      where: { userId_key: { userId: user.id, key } },
      create: { branchId: actor.branchId, userId: user.id, key, title, message, link },
      update: {},
    });
  }
}
export async function critical(
  actor: Actor,
  key: string | undefined,
  payload: any,
  fn: (tx: Tx) => Promise<any>,
) {
  ensure(key && /^[a-zA-Z0-9-]{16,100}$/.test(key), 'Chave de idempotência obrigatória.');
  const fingerprint = hashToken(JSON.stringify(payload));
  const id = `${actor.id}:${key}`;
  return transaction(
    async (tx) => {
      const previous = await tx.idempotency.findUnique({ where: { key: id } });
      if (previous) {
        ensure(previous.fingerprint === fingerprint, 'Chave já utilizada para outra operação.');
        return previous.response;
      }
      const response = JSON.parse(JSON.stringify(await fn(tx)));
      await tx.idempotency.create({ data: { key: id, userId: actor.id, fingerprint, response } });
      return response;
    },
    payload?.action === 'import' ? 300000 : 30000,
  );
}
async function validItems(tx: Tx, items: { palletTypeId: string; quantity: number }[]) {
  ensure(
    new Set(items.map((i) => i.palletTypeId)).size === items.length,
    'Não repita o tipo de palete nos itens.',
  );
  ensure(
    (await tx.palletType.count({
      where: { id: { in: items.map((i) => i.palletTypeId) }, active: true },
    })) === items.length,
    'Tipo de palete inativo ou inexistente.',
  );
}
export class Ledger {
  async dispatch(actor: Actor, input: any, key: string) {
    authorize(actor, 'dispatches', 'create');
    const data = parse(dispatchSchema, input);
    ensure(data.dueDate >= data.date, 'O prazo deve ser posterior à saída.');
    return critical(actor, key, { action: 'dispatch', data }, async (tx) => {
      if(data.trip){
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId}),hashtext(upper(${data.trip})))`;
        const [duplicate]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM pallet_trip_issues WHERE origin_id=${actor.branchId}::uuid AND upper(trim(trip))=upper(${data.trip}) LIMIT 1`;
        ensure(!duplicate,'Esta viagem já está registrada no controle de viagens. Confira o documento original.');
      }
      const [driver, vehicle] = await Promise.all([
        tx.driver.findUnique({ where: { id: data.driverId } }),
        tx.vehicle.findUnique({ where: { id: data.vehicleId } }),
      ]);
      ensure(driver?.active && vehicle?.active, 'Motorista e veículo devem estar ativos.');
      scope(actor, driver.branchId);
      scope(actor, vehicle.branchId);
      await validItems(tx, data.items);
      const policy = await tx.setting.findUnique({ where: { key: 'policy' } });
      const p: any = policy?.value || {};
      if (p.blockOverdueDrivers)
        ensure(
          !(
            await tx.obligation.findMany({
              where: { counterpartyId: driver.id, kind: 'DRIVER', dueDate: { lt: new Date() } },
            })
          ).some((o) => o.confirmed > o.settled),
          'Motorista bloqueado por pendência vencida.',
        );
      const { jackId,jackChecked,...dispatchData }=data;
      const document = await tx.dispatch.create({
        data: {
          ...dispatchData,
          branchId: actor.branchId,
          userId: actor.id,
          code: await code(tx, actor.branchId, 'SAI'),
          items: { create: data.items },
        },
        include: { items: true },
      });
      for (const item of document.items) {
        await stock(
          tx,
          actor,
          actor.branchId,
          item.palletTypeId,
          'AVAILABLE',
          -item.quantity,
          'DRIVER_DISPATCH',
          document.id,
        );
        await stock(
          tx,
          actor,
          actor.branchId,
          item.palletTypeId,
          'DRIVER',
          item.quantity,
          'DRIVER_DISPATCH',
          document.id,
        );
        const o = await tx.obligation.create({
          data: {
            branchId: actor.branchId,
            counterpartyId: driver.id,
            kind: 'DRIVER',
            documentId: document.id,
            itemId: item.id,
            palletTypeId: item.palletTypeId,
            original: item.quantity,
            confirmed: 0,
            dueDate: data.dueDate,
          },
        });
        await obligationMovement(tx, actor, o, item.quantity, 0, document.id, 'DISPATCH');
      }
      if(jackId){
        ensure(jackChecked,'Confirme a inspeção da paleteira vinculada.');
        const {Catalog}=await import('./catalog');
        await new Catalog().jackMovement(actor,jackId,{kind:'WITHDRAW',dispatchId:document.id,driverId:driver.id,responsible:driver.name,location:data.route||vehicle.plate,dueAt:data.dueDate,checklist:{wheels:true,forks:true,hydraulics:true,clean:true}},'jack-'+document.id);
      }
      await audit(tx, actor, 'CREATE', 'dispatches', document.id, document);
      return document;
    });
  }
  async transfer(actor: Actor, input: any, key: string) {
    authorize(actor, 'transfers', 'create');
    const data = parse(transferSchema, input);
    const originId = data.originId || actor.branchId;
    const externalOrigin = originId !== actor.branchId;
    if (externalOrigin) {
      authorize(actor, 'transfers', 'approve');
      ensure(
        data.destinationId === actor.branchId,
        'O registro por comprovante deve ter a sua filial como destino.',
      );
      ensure(
        data.confirmationSource.trim().length >= 5,
        'Informe a origem da comprovação da expedição.',
      );
    }
    ensure(data.destinationId !== originId, 'Origem e destino devem ser diferentes.');
    ensure(data.dueDate >= data.date, 'Prazo anterior à expedição.');
    validatePlate(data.tractor);
    validatePlate(data.trailer);
    if (data.kind === 'DEFINITIVE') authorize(actor, 'transfers', 'approve');
    return critical(actor, key, { action: 'transfer', data }, async (tx) => {
      if(data.trip)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${originId}),hashtext(upper(${data.trip})))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${originId}),hashtext('RPS:'||upper(${data.rps})))`;
      const [duplicate]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM pallet_trip_issues WHERE origin_id=${originId}::uuid
        AND ((${data.trip}<>'' AND upper(trim(trip))=upper(${data.trip})) OR upper(trim(rps))=upper(${data.rps})) LIMIT 1`;
      ensure(!duplicate,'Viagem ou RPS já registrada no controle de viagens. Confira o documento original.');
      ensure(
        await tx.branch.findFirst({ where: { id: originId, active: true } }),
        'Filial de origem indisponível.',
      );
      ensure(
        await tx.branch.findFirst({ where: { id: data.destinationId, active: true } }),
        'Filial de destino inativa ou inexistente.',
      );
      await validItems(tx, data.items);
      ensure(
        !(await tx.transfer.findUnique({
          where: { originId_rps: { originId, rps: data.rps } },
        })),
        'RPS já cadastrada para esta filial emissora.',
      );
      const document = await tx.transfer.create({
        data: {
          ...data,
          tractor: validatePlate(data.tractor),
          trailer: validatePlate(data.trailer),
          originId,
          externalOrigin,
          code: await code(tx, actor.branchId, 'TRF'),
          userId: actor.id,
          items: { create: data.items },
        },
        include: { items: true },
      });
      for (const item of document.items) {
        if (!externalOrigin)
          await stock(
            tx,
            actor,
            originId,
            item.palletTypeId,
            'AVAILABLE',
            -item.quantity,
            'TRANSFER_DISPATCH',
            document.id,
          );
        await stock(
          tx,
          actor,
          originId,
          item.palletTypeId,
          'TRANSIT',
          item.quantity,
          'TRANSFER_DISPATCH',
          document.id,
        );
        if (data.kind === 'LOAN') {
          const obligation = await tx.obligation.create({
            data: {
              branchId: originId,
              counterpartyId: data.destinationId,
              kind: 'BRANCH',
              documentId: document.id,
              itemId: item.id,
              palletTypeId: item.palletTypeId,
              original: item.quantity,
              awaiting: 0,
              dueDate: data.dueDate,
              status: 'AWAITING',
            },
          });
          await obligationMovement(
            tx,
            actor,
            obligation,
            0,
            0,
            document.id,
            'TRANSFER_DISPATCH',
            '',
            item.quantity,
          );
        }
      }
      await audit(tx, actor, 'DISPATCH', 'transfers', document.id, document);
      await notify(
        tx,
        actor,
        `transfer:${document.id}`,
        'Transferência expedida',
        `RPS ${document.rps} aguardando confirmação de recebimento.`,
        '/transfers',
      );
      return document;
    });
  }
  async receive(actor: Actor, id: string, input: any, key: string) {
    authorize(actor, 'transfers', 'create');
    const data = parse(
      require('zod').z.object({
        source: require('zod').z.string().trim().min(5).max(1000),
        checker: require('zod').z.string().min(2),
        items: require('zod')
          .z.array(
            require('zod').z.object({
              itemId: require('zod').z.uuid(),
              received: require('zod').z.number().int().min(0),
            }),
          )
          .min(1),
      }),
      input,
    ) as { source: string; checker: string; items: { itemId: string; received: number }[] };
    return critical(actor, key, { action: 'receipt', id, data }, async (tx) => {
      const t = await tx.transfer.findUniqueOrThrow({ where: { id }, include: { items: true } });
      ensure(
        [t.originId, t.destinationId].includes(actor.branchId) || actor.role === 'SUPERADMIN',
        'Transferência de outra filial.',
      );
      ensure(t.status === 'IN_TRANSIT', 'Recebimento já confirmado.');
      ensure(
        data.items.length === t.items.length &&
          new Set(data.items.map((i) => i.itemId)).size === t.items.length,
        'Informe todos os itens uma única vez.',
      );
      let discrepancy = false;
      const receipt = await tx.transferReceipt.create({
        data: {
          transferId: id,
          source: data.source,
          checker: data.checker,
          userId: actor.id,
          quantities: data.items,
        },
      });
      for (const item of t.items) {
        const entry = data.items.find((i) => i.itemId === item.id);
        ensure(
          entry && entry.received <= item.quantity,
          'Quantidade recebida inválida. Abra uma ocorrência para excedentes.',
        );
        const received = entry.received;
        const missing = item.quantity - received;
        await tx.transferItem.update({ where: { id: item.id }, data: { received } });
        await stock(
          tx,
          actor,
          t.originId,
          item.palletTypeId,
          'TRANSIT',
          -item.quantity,
          'TRANSFER_RECEIPT',
          receipt.id,
        );
        await stock(
          tx,
          actor,
          t.originId,
          item.palletTypeId,
          t.kind === 'LOAN' ? 'EXTERNAL' : 'TRANSFERRED',
          received,
          'TRANSFER_RECEIPT',
          receipt.id,
        );
        await stock(
          tx,
          actor,
          t.originId,
          item.palletTypeId,
          'INVESTIGATION',
          missing,
          'TRANSFER_RECEIPT',
          receipt.id,
        );
        await stock(
          tx,
          actor,
          t.destinationId,
          item.palletTypeId,
          'AVAILABLE',
          received,
          'TRANSFER_RECEIPT',
          receipt.id,
        );
        if (t.kind === 'LOAN') {
          const o = await tx.obligation.findUniqueOrThrow({
            where: { kind_itemId: { kind: 'BRANCH', itemId: item.id } },
          });
          await tx.obligation.update({
            where: { id: o.id },
            data: {
              status: missing ? 'DISCREPANCY' : received ? 'OPEN' : 'CLOSED',
            },
          });
          await obligationMovement(tx, actor, o, received, 0, receipt.id, 'RECEIPT', '', -received);
        }
        if (missing) {
          discrepancy = true;
          await tx.discrepancy.create({
            data: {
              branchId: t.originId,
              transferId: t.id,
              palletTypeId: item.palletTypeId,
              quantity: missing,
              reason: 'Diferença entre expedição e recebimento confirmado.',
              userId: actor.id,
              dueDate: new Date(Date.now() + 7 * 86400000),
            },
          });
        }
      }
      await tx.transfer.update({
        where: { id },
        data: {
          status: discrepancy ? 'DISCREPANCY' : t.kind === 'DEFINITIVE' ? 'CLOSED' : 'OPEN',
          version: { increment: 1 },
        },
      });
      await audit(tx, actor, 'RECEIVE', 'transfers', id, data);
      return receipt;
    });
  }
  async return(actor: Actor, input: any, key: string) {
    return new ReturnWorkflow().create(actor, input, key);
  }
  async confirmReturn(actor: Actor, id: string, input: any, key: string) {
    return new ReturnWorkflow().confirm(actor, id, input, key);
  }
  async applyReturn(tx: Tx, actor: Actor, doc: any) {
    return new ReturnWorkflow().apply(tx, actor, doc);
  }
  async closeDocument(tx: Tx, id: string, kind: string) {
    const obs = await tx.obligation.findMany({ where: { documentId: id } });
    const openDiscrepancy =
      kind === 'BRANCH'
        ? await tx.discrepancy.count({ where: { transferId: id, status: 'OPEN' } })
        : 0;
    const status =
      obs.every((o) => o.confirmed === o.settled && o.awaiting === 0) && !openDiscrepancy
        ? 'CLOSED'
        : openDiscrepancy
          ? 'DISCREPANCY'
          : obs.some((o) => o.settled > 0)
            ? 'PARTIAL'
            : 'OPEN';
    if (kind === 'DRIVER')
      await tx.dispatch.update({ where: { id }, data: { status, version: { increment: 1 } } });
    else await tx.transfer.update({ where: { id }, data: { status, version: { increment: 1 } } });
  }
  async resolve(actor: Actor, id: string, input: any, key: string) {
    authorize(actor, 'transfers', 'approve');
    const { z } = require('zod');
    const data: any = parse(
      z.object({
        resolution: z.enum(['CONFIRMED', 'PHYSICAL_RETURN', 'LOSS', 'CORRECTION']),
        note: z.string().trim().min(10).max(1000),
      }),
      input,
    );
    return critical(actor, key, { action: 'resolve', id, data }, async (tx) => {
      const d = await tx.discrepancy.findUniqueOrThrow({ where: { id } });
      scope(actor, d.branchId);
      ensure(d.status === 'OPEN', 'Ocorrência já resolvida.');
      const t = await tx.transfer.findUniqueOrThrow({
        where: { id: d.transferId },
        include: { items: true },
      });
      const item = t.items.find((i) => i.palletTypeId === d.palletTypeId)!;
      await stock(
        tx,
        actor,
        d.branchId,
        d.palletTypeId,
        'INVESTIGATION',
        -d.quantity,
        'DISCREPANCY',
        d.id,
        data.note,
      );
      const location =
        data.resolution === 'CONFIRMED'
          ? t.kind === 'LOAN'
            ? 'EXTERNAL'
            : 'TRANSFERRED'
          : data.resolution === 'LOSS'
            ? 'LOST'
            : 'AVAILABLE';
      await stock(
        tx,
        actor,
        d.branchId,
        d.palletTypeId,
        location,
        d.quantity,
        'DISCREPANCY',
        d.id,
        data.note,
      );
      if (data.resolution === 'CONFIRMED') {
        await stock(
          tx,
          actor,
          t.destinationId,
          d.palletTypeId,
          'AVAILABLE',
          d.quantity,
          'DISCREPANCY',
          d.id,
          data.note,
        );
        await tx.transferItem.update({
          where: { id: item.id },
          data: { received: { increment: d.quantity } },
        });
      }
      if (t.kind === 'LOAN') {
        const o = await tx.obligation.findUniqueOrThrow({
          where: { kind_itemId: { kind: 'BRANCH', itemId: item.id } },
        });
        await obligationMovement(
          tx,
          actor,
          o,
          data.resolution === 'CONFIRMED' ? d.quantity : 0,
          0,
          d.id,
          'DISCREPANCY',
          data.note,
          -d.quantity,
        );
      }
      await tx.discrepancy.update({
        where: { id },
        data: {
          status: 'RESOLVED',
          resolution: data.resolution,
          resolutionNote: data.note,
          resolvedBy: actor.id,
          resolvedAt: new Date(),
        },
      });
      await this.closeDocument(tx, t.id, 'BRANCH');
      await audit(tx, actor, 'RESOLVE', 'transfers', id, data, d, data.note);
      return { id };
    });
  }
  async adjustment(actor: Actor, input: any, key: string) {
    authorize(actor, 'stock', 'adjust');
    const { z } = require('zod');
    const data: any = parse(
      z.object({
        palletTypeId: z.uuid(),
        quantity: z.number().int().min(-1000000).max(1000000),
        reason: z.string().trim().min(10),
        kind: z.enum(['INITIAL', 'ADJUSTMENT', 'INVENTORY']).default('ADJUSTMENT'),
        counted: z.number().int().nonnegative().optional(),
      }),
      input,
    );
    return critical(actor, key, { action: 'adjustment', data }, async (tx) => {
      const recorded =
        (
          await tx.stockBalance.findUnique({
            where: {
              branchId_palletTypeId_location: {
                branchId: actor.branchId,
                palletTypeId: data.palletTypeId,
                location: 'AVAILABLE',
              },
            },
          })
        )?.quantity || 0;
      if (data.kind === 'INITIAL')
        ensure(
          !(await tx.stockMovement.count({
            where: { branchId: actor.branchId, palletTypeId: data.palletTypeId },
          })),
          'Saldo inicial só pode ser informado antes de movimentações.',
        );
      if (data.kind === 'INVENTORY')
        ensure(
          data.counted !== undefined,
          'Informe explicitamente a quantidade contada no inventário.',
        );
      const quantity = data.kind === 'INVENTORY' ? data.counted - recorded : data.quantity;
      ensure(quantity !== 0, 'Não há diferença para ajustar.');
      const a = await tx.stockAdjustment.create({
        data: { ...data, quantity, recorded, branchId: actor.branchId, userId: actor.id },
      });
      await audit(tx, actor, 'REQUEST', 'stock', a.id, a);
      return a;
    });
  }
  async approveAdjustment(actor: Actor, id: string, approve: boolean, key: string) {
    authorize(actor, 'stock', 'approve');
    return critical(actor, key, { action: 'approveAdjustment', id, approve }, async (tx) => {
      const a = await tx.stockAdjustment.findUniqueOrThrow({ where: { id } });
      scope(actor, a.branchId);
      ensure(a.status === 'PENDING', 'Solicitação já tratada.');
      ensure(
        a.userId !== actor.id || actor.role === 'SUPERADMIN',
        'A aprovação exige outro responsável.',
      );
      if (approve) {
        if (a.kind === 'INVENTORY') {
          const current = await tx.stockBalance.findUnique({
            where: {
              branchId_palletTypeId_location: {
                branchId: a.branchId,
                palletTypeId: a.palletTypeId,
                location: a.location,
              },
            },
          });
          ensure(
            (current?.quantity || 0) === a.recorded,
            'O estoque mudou após a contagem. Faça novo inventário.',
          );
        }
        if (a.kind === 'INITIAL')
          ensure(
            !(await tx.stockMovement.count({
              where: { branchId: a.branchId, palletTypeId: a.palletTypeId },
            })),
            'Já há movimentações para este tipo.',
          );
        await stock(
          tx,
          actor,
          a.branchId,
          a.palletTypeId,
          a.location,
          a.quantity,
          a.kind,
          a.id,
          a.reason,
        );
      }
      const updated = await tx.stockAdjustment.update({
        where: { id },
        data: {
          status: approve ? 'APPROVED' : 'REJECTED',
          approvedAt: new Date(),
          approvedBy: actor.id,
        },
      });
      await audit(tx, actor, approve ? 'APPROVE' : 'REJECT', 'stock', id, updated, a);
      return updated;
    });
  }
  async reverse(actor: Actor, documentId: string, note: string, key: string) {
    authorize(actor, 'stock', 'reverse');
    ensure(note?.trim().length >= 10, 'Justifique o estorno com pelo menos 10 caracteres.');
    return critical(actor, key, { action: 'reverse', documentId, note }, async (tx) => {
      const dispatch = await tx.dispatch.findUnique({ where: { id: documentId } });
      const transfer = await tx.transfer.findUnique({ where: { id: documentId } });
      const ret = await tx.returnDocument.findUnique({
        where: { id: documentId },
        include: { allocations: true },
      });
      ensure(dispatch || transfer || ret, 'Documento não encontrado.');
      const doc = dispatch || transfer || ret!;
      scope(actor, (doc as any).branchId || (doc as any).originId);
      ensure(
        !['REVERSED', 'CANCELLED'].includes(doc.status),
        'Documento já estornado ou cancelado.',
      );
      if(dispatch)ensure(!await tx.jackMovement.count({where:{dispatchId:documentId,jack:{withdrawnAt:{not:null},driverId:dispatch.driverId}}}),'Devolva a paleteira vinculada antes do estorno.');
      if (dispatch || transfer) {
        const obs = await tx.obligation.findMany({ where: { documentId } });
        ensure(!obs.some((o) => o.settled > 0), 'Estorne primeiro as devoluções vinculadas.');
        ensure(
          !(await tx.returnAllocation.count({
            where: {
              obligation: { documentId },
              returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } },
            },
          })),
          'Há retorno em trânsito vinculado.',
        );
        if (transfer)
          ensure(
            transfer.status === 'IN_TRANSIT',
            'Transferência recebida exige resolução formal antes de estorno.',
          );
        for (const o of obs) {
          await obligationMovement(
            tx,
            actor,
            o,
            -o.confirmed,
            0,
            documentId,
            'REVERSAL',
            note,
            -o.awaiting,
          );
          await tx.obligation.update({
            where: { id: o.id },
            data: { status: 'REVERSED' },
          });
        }
      }
      if (ret) {
        ensure(ret.status === 'RECEIVED', 'Somente devoluções recebidas podem ser estornadas.');
        for (const a of ret.allocations) {
          const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
          ensure(
            o.qualityPending - a.qualityDelta >= 0,
            'Estorne primeiro a reposição de qualidade vinculada.',
          );
          await obligationMovement(tx, actor, o, 0, -a.settled, documentId, 'REVERSAL', note);
          await tx.obligation.update({
            where: { id: o.id },
            data: { qualityPending: { decrement: a.qualityDelta }, status: 'OPEN' },
          });
        }
      }
      const entries = await tx.stockMovement.findMany({
        where: { operationId: documentId, kind: { not: 'REVERSAL' } },
      });
      const grouped = new Map<string, (typeof entries)[number]>();
      for (const e of entries) {
        const key = `${e.branchId}:${e.palletTypeId}:${e.location}`;
        const old = grouped.get(key);
        grouped.set(key, { ...e, quantity: e.quantity + (old?.quantity || 0) });
      }
      for (const e of grouped.values())
        await stock(
          tx,
          actor,
          e.branchId,
          e.palletTypeId,
          e.location,
          -e.quantity,
          'REVERSAL',
          documentId,
          note,
        );
      if (dispatch)
        await tx.dispatch.update({
          where: { id: documentId },
          data: { status: 'REVERSED', version: { increment: 1 } },
        });
      if (transfer)
        await tx.transfer.update({
          where: { id: documentId },
          data: { status: 'REVERSED', version: { increment: 1 } },
        });
      if (ret) {
        await tx.returnDocument.update({ where: { id: documentId }, data: { status: 'REVERSED' } });
        for (const a of ret.allocations) {
          const o = await tx.obligation.findUniqueOrThrow({ where: { id: a.obligationId } });
          await this.closeDocument(tx, o.documentId, o.kind);
        }
      }
      await audit(tx, actor, 'REVERSE', 'stock', documentId, { status: 'REVERSED' }, doc, note);
      return { id: documentId };
    });
  }
}
