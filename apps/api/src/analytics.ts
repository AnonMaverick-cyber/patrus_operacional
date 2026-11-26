import { db } from './db';
import { Actor, authorize, can } from './access';
import { ensure } from './validation';
import { Queries, period } from './queries';
const day = (d: Date | number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(d);
const sum = (rows: any[], key: string) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
const latest = (rows: any[], key: string) =>
  rows.length ? rows.reduce((a, b) => (+new Date(a[key]) > +new Date(b[key]) ? a : b))[key] : null;
export async function branchBalances(actor: Actor, asOf?: string, palletTypeId?: string) {
  authorize(actor, 'transfers');
  const cutoff = asOf ? new Date(asOf) : new Date();
  ensure(!isNaN(+cutoff), 'Data de consulta inválida.');
  const relevant = {
    kind: 'BRANCH',
    ...(palletTypeId ? { palletTypeId } : {}),
    OR: [{ branchId: actor.branchId }, { counterpartyId: actor.branchId }],
  };
  const [branches, obs, moves, docs, returns, collections] = await Promise.all([
    db.branch.findMany({ where: { id: { not: actor.branchId } }, orderBy: { code: 'asc' } }),
    db.obligation.findMany({ where: relevant }),
    db.obligationMovement.findMany({
      where: { effectiveAt: { lte: cutoff }, obligation: relevant },
      include: { obligation: true },
      orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.transfer.findMany({
      where: { OR: [{ originId: actor.branchId }, { destinationId: actor.branchId }] },
    }),
    db.returnDocument.findMany({
      where: {
        OR: [
          { branchId: actor.branchId },
          { creditorId: actor.branchId },
          { senderId: actor.branchId },
        ],
      },
    }),
    db.collection.findMany({
      where: { branchId: actor.branchId, kind: 'BRANCH', createdAt: { lte: cutoff } },
    }),
  ]);
  const docMap = new Map(docs.map((d) => [d.id, d]));
  const returnMap = new Map(returns.map((r) => [r.id, r]));
  return branches.map((b) => {
    const outward = obs.filter((o) => o.branchId === actor.branchId && o.counterpartyId === b.id),
      inward = obs.filter((o) => o.counterpartyId === actor.branchId && o.branchId === b.id);
    const entries = (items: any[]) => {
      const ids = new Set(items.map((o) => o.id));
      return moves.filter((m) => ids.has(m.obligationId));
    };
    const balance = (items: any[]) =>
      entries(items).reduce((s, m) => s + m.confirmedDelta - m.settledDelta, 0);
    const outEntries = entries(outward),
      inEntries = entries(inward);
    const sent = outward.reduce((s, o) => {
      const lines = outEntries.filter((m) => m.obligationId === o.id);
      const original =
        lines
          .filter((m) => m.kind === 'TRANSFER_DISPATCH')
          .reduce((n, m) => n + m.awaitingDelta, 0) ||
        lines
          .filter((m) => m.kind === 'MIGRATION_OPENING')
          .reduce((n, m) => n + m.confirmedDelta, 0);
      return (
        s +
        original +
        lines
          .filter((m) => m.kind === 'REVERSAL' && m.operationId === o.documentId)
          .reduce((n, m) => n + m.confirmedDelta + m.awaitingDelta, 0)
      );
    }, 0);
    const awaiting = outEntries.reduce((s, m) => s + m.awaitingDelta, 0);
    const relatedDocs = docs.filter(
      (t) => t.originId === actor.branchId && t.destinationId === b.id && t.date <= cutoff,
    );
    const relatedReturns = returns.filter(
      (r) =>
        r.creditorId === actor.branchId &&
        r.senderId === b.id &&
        r.receivedAt &&
        r.receivedAt <= cutoff &&
        r.status === 'RECEIVED',
    );
    const collection = collections
      .filter((c) => c.counterpartyId === b.id)
      .sort((a, b) => +b.createdAt - +a.createdAt)[0];
    const pending = outward.filter((o) => balance([o]) > 0);
    const inTransit = outward.reduce((total, o) => {
      const lines = outEntries.filter((m) => m.obligationId === o.id);
      return (
        total +
        (lines.some((m) => m.kind === 'RECEIPT')
          ? 0
          : lines.reduce((s, m) => s + m.awaitingDelta, 0))
      );
    }, 0);
    const openDocuments = new Set(
      outward
        .filter(
          (o) =>
            balance([o]) > 0 ||
            outEntries
              .filter((m) => m.obligationId === o.id)
              .reduce((s, m) => s + m.awaitingDelta, 0) > 0,
        )
        .map((o) => o.documentId),
    );
    const nextDue = pending.sort((a, b) => +a.dueDate - +b.dueDate)[0]?.dueDate || null;
    return {
      ...b,
      receivable: balance(outward),
      payable: balance(inward),
      sent,
      returned: outEntries
        .filter((m) => m.kind === 'RETURN' || m.kind === 'REVERSAL')
        .reduce((s, m) => s + m.settledDelta, 0),
      awaiting,
      inTransit,
      divergent: Math.max(0, awaiting - inTransit),
      overdue: balance(outward.filter((o) => o.dueDate < cutoff)),
      open: openDocuments.size,
      lastSent: latest(relatedDocs, 'date'),
      lastReturn: latest(relatedReturns, 'receivedAt'),
      lastCollection: collection?.createdAt || null,
      nextDue,
      responsible: collection?.responsible || b.contact,
      oldest: pending.length
        ? pending.reduce((a, b) => (+a.createdAt < +b.createdAt ? a : b)).createdAt
        : null,
      statement: entries([...outward, ...inward]).map((m) => {
        const original = docMap.get(m.obligation.documentId),
          ret = returnMap.get(m.operationId);
        return {
          ...m,
          date: m.effectiveAt,
          document: ret?.code || original?.code || '',
          rps: ret?.rps || original?.rps || '',
          sourceDocumentId: ret?.id || original?.id,
          sourceModule: ret ? 'returns' : 'transfers',
          direction: m.obligation.branchId === actor.branchId ? 'RECEIVABLE' : 'PAYABLE',
        };
      }),
    };
  });
}
export async function dashboard(actor: Actor, q: any) {
  authorize(actor, 'dashboard');
  const p = period(q),
    now = new Date(),
    from = p?.gte || new Date(`${day(Date.now() - 29 * 86400000)}T00:00:00-03:00`),
    to = p?.lte || now;
  ensure(+to - +from <= 367 * 86400000, 'Selecione até 366 dias para o dashboard.');
  const canStock = can(actor, 'stock'),
    canDrivers = can(actor, 'dispatches'),
    canTransfers = can(actor, 'transfers'),
    canReturns = can(actor, 'returns');
  const docFilter: any = {
    branchId: actor.branchId,
    ...(q.driverId ? { driverId: q.driverId } : {}),
    ...(q.vehicleId ? { vehicleId: q.vehicleId } : {}),
    ...(q.palletTypeId ? { items: { some: { palletTypeId: q.palletTypeId } } } : {}),
    ...(q.carrier ? { driver: { carrier: { contains: q.carrier, mode: 'insensitive' } } } : {}),
  };
  const [
    stockHistory,
    driverObs,
    branchObs,
    dispatches,
    transfers,
    returns,
    jacks,
    adjustments,
    branches,
    policy,
    inbound,
    transitReturns,
  ] = await Promise.all([
    canStock
      ? db.stockMovement.findMany({
          where: {
            branchId: actor.branchId,
            effectiveAt: { lte: to },
            ...(q.palletTypeId ? { palletTypeId: q.palletTypeId } : {}),
          },
          orderBy: { effectiveAt: 'asc' },
        })
      : [],
    canDrivers
      ? new Queries().obligations(actor, {
          ...q,
          from: undefined,
          to: undefined,
          asOf: to.toISOString(),
          kind: 'DRIVER',
        })
      : [],
    canTransfers
      ? new Queries().obligations(actor, {
          ...q,
          from: undefined,
          to: undefined,
          asOf: to.toISOString(),
          kind: 'BRANCH',
        })
      : [],
    canDrivers
      ? db.dispatch.findMany({
          where: {
            ...docFilter,
            date: { gte: from, lte: to },
            status: { notIn: ['REVERSED', 'CANCELLED'] },
          },
          include: { items: true },
        })
      : [],
    canTransfers
      ? db.transfer.findMany({
          where: {
            originId: actor.branchId,
            date: { gte: from, lte: to },
            status: { notIn: ['REVERSED', 'CANCELLED'] },
            ...(q.palletTypeId ? { items: { some: { palletTypeId: q.palletTypeId } } } : {}),
          },
          include: { items: true },
        })
      : [],
    canReturns
      ? db.returnDocument.findMany({
          where: {
            creditorId: actor.branchId,
            receivedAt: { lte: to > now ? to : now },
            status: 'RECEIVED',
            ...(q.driverId ? { kind: 'DRIVER', counterpartyId: q.driverId } : {}),
            ...(q.palletTypeId
              ? { allocations: { some: { obligation: { palletTypeId: q.palletTypeId } } } }
              : {}),
          },
          include: { allocations: { include: { obligation: true } } },
        })
      : [],
    can(actor, 'jacks') ? db.palletJack.findMany({ where: { branchId: actor.branchId } }) : [],
    canStock
      ? db.stockAdjustment.count({ where: { branchId: actor.branchId, status: 'PENDING' } })
      : 0,
    canTransfers ? branchBalances(actor, to.toISOString(), q.palletTypeId) : [],
    db.setting.findUnique({ where: { key: 'policy' } }),
    canTransfers
      ? db.transfer.findMany({
          where: {
            destinationId: actor.branchId,
            date: { gte: from, lte: to },
            status: { notIn: ['REVERSED', 'CANCELLED'] },
          },
          include: { items: true },
        })
      : [],
    canReturns
      ? db.returnDocument.findMany({
          where: {
            OR: [{ creditorId: actor.branchId }, { senderId: actor.branchId }],
            status: { in: ['PLANNED', 'IN_TRANSIT'] },
          },
          include: { allocations: { include: { obligation: true } } },
        })
      : [],
  ]);
  const quantity = (location: string) =>
    stockHistory.filter((s) => s.location === location).reduce((s, m) => s + m.quantity, 0);
  const obs = [...driverObs, ...branchObs];
  const byType = (a: any) => !q.palletTypeId || a.palletTypeId === q.palletTypeId;
  const returnRows = returns.filter((r) => r.receivedAt && r.receivedAt >= from);
  const returnQty = (r: any) =>
    r.allocations
      .filter((a: any) => byType(a.obligation))
      .reduce((s: number, a: any) => s + a.good + a.damaged, 0);
  let available = stockHistory
    .filter((s) => s.location === 'AVAILABLE' && s.effectiveAt < from)
    .reduce((s, m) => s + m.quantity, 0);
  const daily: any[] = [];
  for (let t = +from; t <= +to; t += 86400000) {
    const key = day(t),
      same = (date: Date) => day(date) === key;
    available += stockHistory
      .filter((s) => s.location === 'AVAILABLE' && s.effectiveAt >= from && same(s.effectiveAt))
      .reduce((s, m) => s + m.quantity, 0);
    daily.push({
      date: key,
      out: dispatches
        .filter((d) => same(d.date))
        .reduce((s, d) => s + d.items.filter(byType).reduce((n, i) => n + i.quantity, 0), 0),
      returned: returnRows.filter((r) => same(r.receivedAt!)).reduce((s, r) => s + returnQty(r), 0),
      stock: available,
      transfers: transfers
        .filter((d) => same(d.date))
        .reduce((s, d) => s + d.items.filter(byType).reduce((n, i) => n + i.quantity, 0), 0),
    });
  }
  const byWeek = new Map<string, any>();
  const byMonth = new Map<string, any>();
  for (const d of daily) {
    const dt = new Date(d.date + 'T12:00:00Z');
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    const week = dt.toISOString().slice(0, 10),
      month = d.date.slice(0, 7);
    const w = byWeek.get(week) || { date: week, out: 0, returned: 0, transfers: 0 };
    w.out += d.out;
    w.returned += d.returned;
    w.transfers += d.transfers;
    byWeek.set(week, w);
    const m = byMonth.get(month) || { date: month, out: 0, returned: 0, transfers: 0, stock: 0 };
    m.out += d.out;
    m.returned += d.returned;
    m.transfers += d.transfers;
    m.stock = d.stock;
    byMonth.set(month, m);
  }
  const debtors = driverObs.filter((o) => o.pending > 0);
  const driverRank = Object.values(
    debtors.reduce((g: any, o) => {
      g[o.counterpartyId] ||= { name: o.counterparty, pending: 0 };
      g[o.counterpartyId].pending += o.pending;
      return g;
    }, {}),
  )
    .sort((a: any, b: any) => b.pending - a.pending)
    .slice(0, 10);
  const bands = ((policy?.value as any)?.agingBands || [3, 7, 15, 30]) as number[];
  let start = 1;
  const aging = [
    { name: 'No prazo', value: obs.filter((o) => !o.overdue).reduce((s, o) => s + o.pending, 0) },
    ...bands.map((end) => {
      const result = {
        name: `${start}–${end} dias`,
        value: obs
          .filter((o) => o.days >= start && o.days <= end)
          .reduce((s, o) => s + o.pending, 0),
      };
      start = end + 1;
      return result;
    }),
    {
      name: `Acima de ${bands.at(-1)} dias`,
      value: obs.filter((o) => o.days > bands.at(-1)!).reduce((s, o) => s + o.pending, 0),
    },
  ];
  return {
    asOf: to,
    period: { from, to },
    indicators: {
      available: quantity('AVAILABLE'),
      reserved: quantity('RESERVED'),
      withDrivers: quantity('DRIVER'),
      withBranches: quantity('EXTERNAL'),
      inTransit: quantity('TRANSIT'),
      investigation: quantity('INVESTIGATION'),
      quarantine: quantity('QUARANTINE'),
      receivable: sum(branches, 'receivable'),
      payable: sum(branches, 'payable'),
      overdue: obs.filter((o) => o.overdue).reduce((s, o) => s + o.pending, 0),
      drivers: new Set(debtors.map((o) => o.counterpartyId)).size,
      vehicles: new Set(debtors.map((o) => o.plate)).size,
      rps: branchObs.filter((o) => o.pending > 0 || o.awaiting > 0).length,
      returnsToday: returns
        .filter((r) => r.receivedAt && day(r.receivedAt) === day(now))
        .reduce((s, r) => s + returnQty(r), 0),
      jacksAvailable: jacks.filter((j) => j.status === 'AVAILABLE').length,
      jacksUnavailable: jacks.filter((j) => j.status !== 'AVAILABLE').length,
      adjustments,
      periodOut: daily.reduce((s, d) => s + d.out, 0),
      periodReturned: daily.reduce((s, d) => s + d.returned, 0),
      periodTransfers: daily.reduce((s, d) => s + d.transfers, 0),
      receivedFromBranches: inbound.reduce(
        (s, t) => s + t.items.filter(byType).reduce((n, i) => n + i.received, 0),
        0,
      ),
      returnsInTransit: transitReturns.reduce((s, r) => s + returnQty(r), 0),
    },
    daily,
    weekly: [...byWeek.values()],
    monthly: [...byMonth.values()],
    drivers: driverRank,
    branches: branches
      .filter((b) => b.receivable > 0)
      .sort((a, b) => b.receivable - a.receivable)
      .slice(0, 10),
    recent: obs
      .filter((o) => o.pending > 0)
      .sort((a, b) => +a.dueDate - +b.dueDate)
      .slice(0, 10),
    aging,
  };
}
