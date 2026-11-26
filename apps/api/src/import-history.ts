import { Tx, withEffectiveDate } from './db';
import { Actor } from './access';
import { Ledger, code, stock, obligationMovement, audit } from './ledger';
import { Operations } from './operations';
import { Catalog } from './catalog';
import { ensure } from './validation';
import { createHash } from 'node:crypto';
export const historyFields: Record<string, string[]> = {
  jacks: [
    'code',
    'asset',
    'type',
    'brand',
    'model',
    'serial',
    'capacity',
    'location',
    'responsible',
    'condition',
    'status',
    'maintenanceDue',
    'notes',
  ],
  'dispatch-history': [
    'document',
    'driver',
    'trip',
    'plate',
    'palletCode',
    'quantity',
    'date',
    'dueDate',
    'checker',
    'route',
    'trailer',
    'notes',
  ],
  'return-history': [
    'returnDocument',
    'document',
    'driver',
    'palletCode',
    'good',
    'damaged',
    'date',
    'plate',
    'checker',
    'notes',
  ],
  'transfer-history': [
    'rps',
    'originBranchCode',
    'branchCode',
    'driver',
    'tractor',
    'trailer',
    'palletCode',
    'quantity',
    'date',
    'rpsDate',
    'dueDate',
    'checker',
    'notes',
  ],
  'receipt-history': [
    'rps',
    'originBranchCode',
    'palletCode',
    'received',
    'date',
    'source',
    'checker',
  ],
  'transfer-return-history': [
    'returnDocument',
    'rps',
    'branchCode',
    'direction',
    'palletCode',
    'good',
    'damaged',
    'date',
    'plate',
    'checker',
    'source',
    'status',
    'notes',
  ],
  'branch-payables': ['branchCode', 'palletCode', 'quantity', 'dueDate', 'document'],
};
export const historyRequired: Record<string, string[]> = {
  jacks: ['code', 'location'],
  'dispatch-history': ['document', 'driver', 'plate', 'palletCode', 'quantity', 'date', 'dueDate'],
  'return-history': ['returnDocument', 'document', 'driver', 'palletCode', 'good', 'date'],
  'transfer-history': [
    'rps',
    'branchCode',
    'driver',
    'tractor',
    'trailer',
    'palletCode',
    'quantity',
    'date',
    'dueDate',
  ],
  'receipt-history': ['rps', 'palletCode', 'received', 'date'],
  'transfer-return-history': ['returnDocument', 'rps', 'branchCode', 'palletCode', 'good', 'date'],
  'branch-payables': ['branchCode', 'palletCode', 'quantity', 'dueDate'],
};
historyFields.history = [
  'operation',
  'trip',
  'document',
  'returnDocument',
  'rps',
  'originBranchCode',
  'branchCode',
  'direction',
  'driver',
  'plate',
  'tractor',
  'trailer',
  'palletCode',
  'quantity',
  'received',
  'good',
  'damaged',
  'date',
  'rpsDate',
  'dueDate',
  'checker',
  'source',
  'status',
  'route',
  'notes',
];
historyRequired.history = ['operation', 'palletCode', 'date'];
export const isHistory = (target: string) => target === 'history' || target.endsWith('-history');
export function historyTarget(operation: string) {
  const names: Record<string, string> = {
    SAIDA: 'dispatch-history',
    RETORNO: 'return-history',
    TRANSFERENCIA: 'transfer-history',
    RECEBIMENTO: 'receipt-history',
    RETORNO_FILIAL: 'transfer-return-history',
  };
  return names[operation] || operation;
}
export function sourceKey(target: string, data: any) {
  const keys =
    target === 'dispatch-history'
      ? ['document', 'palletCode']
      : target === 'return-history'
        ? ['returnDocument', 'document', 'palletCode']
        : target === 'transfer-history'
          ? ['rps', 'originBranchCode', 'palletCode']
          : target === 'receipt-history'
            ? ['rps', 'originBranchCode', 'palletCode']
            : target === 'transfer-return-history'
              ? ['returnDocument', 'rps', 'branchCode', 'direction', 'palletCode']
              : null;
  return createHash('sha256')
    .update(
      target +
        '|' +
        JSON.stringify(
          keys
            ? keys.map((k) =>
                String(data[k] || '')
                  .trim()
                  .toLowerCase(),
              )
            : data,
        ),
    )
    .digest('hex');
}
export function excelDate(value: any, date1904 = false): string | undefined {
  if (value === '' || value === undefined || value === null) return undefined;
  if (typeof value === 'number') {
    const dt = new Date(Math.round((value - 25569 + (date1904 ? 1462 : 0)) * 86400000));
    ensure(!isNaN(+dt), 'Data serial inválida.');
    return dt.toISOString();
  }
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const check = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
    ensure(
      check.getUTCFullYear() === +iso[1] &&
        check.getUTCMonth() === +iso[2] - 1 &&
        check.getUTCDate() === +iso[3],
      'Data de calendário inválida.',
    );
  }
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (match) {
    const [, d, m, y, h = '23', min = '59', sec = '59'] = match;
    const check = new Date(Date.UTC(+y, +m - 1, +d));
    ensure(
      check.getUTCDate() === +d &&
        check.getUTCMonth() === +m - 1 &&
        +h < 24 &&
        +min < 60 &&
        +sec < 60,
      'Data de calendário inválida.',
    );
    return new Date(`${y}-${m}-${d}T${h}:${min}:${sec}-03:00`).toISOString();
  }
  const dt = new Date(text);
  ensure(!isNaN(+dt), 'Data inválida.');
  return dt.toISOString();
}
export async function commitExtended(tx: Tx, actor: Actor, batch: any, rows: any[]) {
  let imported = 0;
  const target = batch.target;
  const usable = [];
  if (target === 'history') {
    const grouped = new Map<string, any[]>();
    for (const r of rows.filter((r) => r.valid)) {
      const t = historyTarget(r.data.operation);
      ensure(isHistory(t) && t !== 'history', 'Operação de histórico inválida.');
      const k =
        t + ':' + r.data.date + ':' + (r.data.returnDocument || r.data.document || r.data.rps);
      const g = grouped.get(k) || [];
      g.push(r);
      grouped.set(k, g);
    }
    for (const g of [...grouped.values()].sort(
      (a, b) => +new Date(a[0].data.date) - +new Date(b[0].data.date),
    ))
      imported += await commitExtended(
        tx,
        actor,
        { ...batch, target: historyTarget(g[0].data.operation) },
        g,
      );
    return imported;
  }
  for (const r of rows.filter((r) => r.valid)) {
    const key = sourceKey(target, r.data);
    if (
      await tx.importRecord.findUnique({
        where: { branchId_sourceKey: { branchId: actor.branchId, sourceKey: key } },
      })
    )
      continue;
    usable.push({ ...r, key });
  }
  if (target === 'jacks') {
    for (const r of usable) {
      const d = r.data;
      if (await tx.palletJack.findUnique({ where: { code: d.code } })) continue;
      const { status, ...fields } = d;
      const jack = await new Catalog().save(actor, 'jacks', {
        ...fields,
        type: d.type || 'Manual',
        capacity: d.capacity || 2000,
        location: d.location,
        maintenanceDue: d.maintenanceDue || undefined,
      });
      if (status && status !== 'AVAILABLE') {
        ensure(
          [
            'IN_USE',
            'LOANED',
            'TRANSFER',
            'MAINTENANCE',
            'WAITING_PARTS',
            'UNAVAILABLE',
            'RETIRED',
          ].includes(status),
          'Situação de equipamento inválida.',
        );
        ensure(d.responsible, 'Responsável obrigatório para equipamento indisponível.');
        await tx.palletJack.update({ where: { id: jack.id }, data: { status } });
      }
      await tx.jackMovement.create({
        data: {
          jackId: jack.id,
          branchId: actor.branchId,
          kind: 'MIGRATION_OPENING',
          responsible: d.responsible || actor.name,
          location: d.location,
          checklist: {},
          notes: 'Cadastro inicial importado: ' + batch.filename,
          userId: actor.id,
        },
      });
      await tx.importRecord.create({
        data: { branchId: actor.branchId, batchId: batch.id, sourceKey: r.key, targetId: jack.id },
      });
      imported++;
    }
    return imported;
  }
  if (target === 'branch-payables') {
    for (const r of usable) {
      const d = r.data,
        origin = await tx.branch.findUniqueOrThrow({ where: { code: d.branchCode } }),
        pt = await tx.palletType.findUniqueOrThrow({ where: { code: d.palletCode } });
      ensure(origin.id !== actor.branchId, 'A filial credora deve ser outra unidade.');
      await withEffectiveDate(new Date(batch.cutoff), async () => {
        const doc = await tx.transfer.create({
          data: {
            code: await code(tx, actor.branchId, 'TRF'),
            originId: origin.id,
            destinationId: actor.branchId,
            externalOrigin: true,
            rps: d.document || 'IMPLANTACAO-' + r.key.slice(0, 16),
            date: batch.cutoff,
            rpsDate: batch.cutoff,
            dueDate: new Date(d.dueDate),
            driver: 'Saldo de implantação',
            tractor: '',
            trailer: '',
            checker: actor.name,
            userId: actor.id,
            status: 'OPEN',
            notes: 'SALDO DE IMPLANTAÇÃO — obrigação de SSA com filial credora.',
            items: { create: { palletTypeId: pt.id, quantity: d.quantity, received: d.quantity } },
          },
          include: { items: true },
        });
        const o = await tx.obligation.create({
          data: {
            branchId: origin.id,
            counterpartyId: actor.branchId,
            kind: 'BRANCH',
            documentId: doc.id,
            itemId: doc.items[0].id,
            palletTypeId: pt.id,
            original: d.quantity,
            dueDate: new Date(d.dueDate),
          },
        });
        await obligationMovement(tx, actor, o, d.quantity, 0, batch.id, 'MIGRATION_OPENING');
        await stock(
          tx,
          actor,
          origin.id,
          pt.id,
          'EXTERNAL',
          d.quantity,
          'MIGRATION_OPENING',
          batch.id,
        );
        await tx.importRecord.create({
          data: { branchId: actor.branchId, batchId: batch.id, sourceKey: r.key, targetId: doc.id },
        });
      });
      imported++;
    }
    return imported;
  }
  const groups = new Map<string, any[]>();
  for (const r of usable) {
    const group =
      target === 'dispatch-history'
        ? r.data.document
        : target === 'return-history' || target === 'transfer-return-history'
          ? r.data.returnDocument
          : r.data.rps;
    const key = String(group).trim();
    const g = groups.get(key) || [];
    g.push(r);
    groups.set(key, g);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => +new Date(a[0].data.date) - +new Date(b[0].data.date),
  );
  for (const group of ordered) {
    const d = group[0].data;
    ensure(
      group.every((r) => r.data.date === d.date),
      'Um documento possui datas incompatíveis na planilha.',
    );
    const operationKey = createHash('sha256')
      .update(batch.id+':'+target + group.map((g) => g.key).join(''))
      .digest('hex');
    const result: any = await withEffectiveDate(new Date(d.date), async () => {
      const checker = d.checker || actor.name;
      const notes = `HISTÓRICO IMPORTADO — ${batch.filename}. ${d.notes || ''}`;
      const ledger = new Ledger();
      if (target === 'dispatch-history') {
        const driver = await tx.driver.findFirstOrThrow({
            where: {
              branchId: actor.branchId,
              name: { equals: d.driver, mode: 'insensitive' },
              active: true,
            },
          }),
          vehicle = await tx.vehicle.findFirstOrThrow({
            where: { branchId: actor.branchId, plate: d.plate, active: true },
          });
        ensure(
          !(await tx.dispatch.findFirst({
            where: { branchId: actor.branchId, document: d.document,status:{notIn:['REVERSED','CANCELLED']} },
          })),
          'Documento de saída já existente.',
        );
        const items = [];
        for (const r of group) {
          ensure(
            r.data.driver === d.driver && r.data.plate === d.plate,
            'Um documento possui responsáveis incompatíveis.',
          );
          const type = await tx.palletType.findUniqueOrThrow({
            where: { code: r.data.palletCode },
          });
          items.push({ palletTypeId: type.id, quantity: r.data.quantity });
        }
        return ledger.dispatch(
          actor,
          {
            driverId: driver.id,
            vehicleId: vehicle.id,
            date: d.date,
            dueDate: d.dueDate,
            document: d.document,trip:d.trip||'',
            checker,
            route: d.route || '',
            trailer: d.trailer || '',
            notes,
            items,
          },
          operationKey,
        );
      }
      if (target === 'transfer-history') {
        const origin = d.originBranchCode
            ? await tx.branch.findUniqueOrThrow({ where: { code: d.originBranchCode } })
            : null,
          destination = await tx.branch.findUniqueOrThrow({ where: { code: d.branchCode } });
        const items = [];
        for (const r of group) {
          const type = await tx.palletType.findUniqueOrThrow({
            where: { code: r.data.palletCode },
          });
          items.push({ palletTypeId: type.id, quantity: r.data.quantity });
        }
        return ledger.transfer(
          actor,
          {
            originId: origin?.id,
            destinationId: destination.id,
            rps: d.rps,
            rpsDate: d.rpsDate || d.date,
            date: d.date,
            dueDate: d.dueDate,
            driver: d.driver,
            trip:d.trip||'',tractor: d.tractor,
            trailer: d.trailer,
            checker,
            notes,
            confirmationSource: 'Registro legado: ' + batch.filename,
            items,
          },
          operationKey,
        );
      }
      if (target === 'receipt-history') {
        const origin = d.originBranchCode
          ? await tx.branch.findUniqueOrThrow({ where: { code: d.originBranchCode } })
          : { id: actor.branchId };
        const t = await tx.transfer.findUniqueOrThrow({
          where: { originId_rps: { originId: origin.id, rps: d.rps } },
          include: { items: { include: { palletType: true } } },
        });
        const items = t.items.map((i) => {
          const row = group.find((r) => r.data.palletCode === i.palletType.code);
          ensure(row, 'Informe todos os tipos da RPS no recebimento importado.');
          return { itemId: i.id, received: row.data.received };
        });
        return ledger.receive(
          actor,
          t.id,
          { source: d.source || 'Registro legado: ' + batch.filename, checker, items },
          operationKey,
        );
      }
      const branchReturn = target === 'transfer-return-history';
      const direction = d.direction || 'INBOUND';
      let partyId: string;
      if (branchReturn) {
        partyId = (await tx.branch.findUniqueOrThrow({ where: { code: d.branchCode } })).id;
      } else
        partyId = (
          await tx.driver.findFirstOrThrow({
            where: { branchId: actor.branchId, name: { equals: d.driver, mode: 'insensitive' } },
          })
        ).id;
      const allocations = [];
      for (const r of group) {
        const line = r.data,
          type = await tx.palletType.findUniqueOrThrow({ where: { code: line.palletCode } });
        let documentId: string;
        if (branchReturn) {
          const originId = direction === 'OUTBOUND' ? partyId : actor.branchId;
          documentId = (
            await tx.transfer.findUniqueOrThrow({
              where: { originId_rps: { originId, rps: line.rps } },
            })
          ).id;
        } else
          documentId = (
            await tx.dispatch.findFirstOrThrow({
              where: { branchId: actor.branchId, document: line.document, driverId: partyId },
            })
          ).id;
        const o = await tx.obligation.findFirstOrThrow({
          where: { documentId, palletTypeId: type.id },
        });
        allocations.push({ obligationId: o.id, good: line.good || 0, damaged: line.damaged || 0 });
      }
      return ledger.return(
        actor,
        {
          kind: branchReturn ? 'BRANCH' : 'DRIVER',
          direction,
          counterpartyId: partyId,
          rps: branchReturn ? d.returnDocument : undefined,
          date: d.date,
          vehicle: d.plate || '',
          checker,
          source: d.source || 'Registro legado: ' + batch.filename,
          notes: notes + ' Identificador legado: ' + d.returnDocument,
          manual: true,
          planned: d.status === 'PLANNED',
          inTransit: d.status === 'IN_TRANSIT',
          allocations,
        },
        operationKey,
      );
    });
    for (const r of group) {
      await tx.importRecord.create({
        data: {
          branchId: actor.branchId,
          batchId: batch.id,
          sourceKey: r.key,
          targetId: result.id,
        },
      });
      imported++;
    }
  }
  return imported;
}
