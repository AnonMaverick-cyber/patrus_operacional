import { db } from './db';
import { Actor, authorize, safeUser } from './access';
import { ensure } from './validation';
import { branchBalances as computeBalances, dashboard as computeDashboard } from './analytics';
export const pagination = (q: any) => {
  const page = Number(q.page || 1),
    take = Number(q.limit || 20);
  ensure(
    Number.isSafeInteger(page) &&
      page > 0 &&
      page <= 1000000 &&
      Number.isSafeInteger(take) &&
      take > 0 &&
      take <= 100,
    'Paginação inválida.',
  );
  return { skip: (page - 1) * take, take };
};
export function period(q: any) {
  const date: any = {};
  if (q.from) {
    const d = new Date(q.from);
    ensure(!isNaN(+d), 'Data inicial inválida.');
    date.gte = d;
  }
  if (q.to) {
    const d = new Date(q.to);
    ensure(!isNaN(+d), 'Data final inválida.');
    date.lte = d;
  }
  ensure(
    !date.gte || !date.lte || date.gte <= date.lte,
    'A data inicial deve ser anterior à final.',
  );
  return Object.keys(date).length ? date : undefined;
}
export function enrichedObligation(
  o: any,
  drivers: Map<string, any>,
  branches: Map<string, any>,
  docs: Map<string, any>,
  now = new Date(),
) {
  const doc = docs.get(o.documentId);
  const pending = o.confirmed - o.settled;
  const overdue = pending > 0 && o.dueDate < now;
  const days = overdue ? Math.ceil((+now - +o.dueDate) / 86400000) : 0;
  return {
    ...o,
    pending,
    overdue,
    days,
    counterparty:
      o.kind === 'DRIVER'
        ? drivers.get(o.counterpartyId)?.name
        : branches.get(o.counterpartyId)?.name,
    document: doc?.code || o.documentId,
    rps: doc?.rps || doc?.document || '',
    plate: doc?.vehicle?.plate || doc?.tractor || '',
    status:
      o.status === 'REVERSED'
        ? 'REVERSED'
        : pending === 0 && o.awaiting === 0
          ? 'CLOSED'
          : o.awaiting
            ? 'DISCREPANCY'
            : o.settled > 0
              ? 'PARTIAL'
              : 'OPEN',
  };
}
export class Queries {
  async obligations(actor: Actor, q: any = {}) {
    const kind = q.direction === 'OUTBOUND' ? 'BRANCH' : q.kind || 'DRIVER';
    ensure(['DRIVER', 'BRANCH'].includes(kind), 'Tipo de responsabilidade inválido.');
    q = { ...q, kind };
    authorize(actor, q.kind === 'BRANCH' ? 'transfers' : 'dispatches');
    const outbound = q.direction === 'OUTBOUND';
    const scopeWhere: any = outbound
      ? {
          kind: 'BRANCH',
          counterpartyId: actor.branchId,
          ...(q.counterpartyId ? { branchId: q.counterpartyId } : {}),
        }
      : {
          branchId: actor.branchId,
          ...(q.kind ? { kind: q.kind } : {}),
          ...(q.counterpartyId ? { counterpartyId: q.counterpartyId } : {}),
        };
    let all = await db.obligation.findMany({
      where: { ...scopeWhere, ...(q.palletTypeId ? { palletTypeId: q.palletTypeId } : {}) },
      include: {
        palletType: true,
        allocations: { where: { returnDocument: { status: { in: ['PLANNED', 'IN_TRANSIT'] } } } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (q.asOf) {
      const at = new Date(q.asOf);
      ensure(!isNaN(+at), 'Data de saldo inválida.');
      const moves = await db.obligationMovement.findMany({
        where: { obligationId: { in: all.map((o) => o.id) }, effectiveAt: { lte: at } },
      });
      all = all
        .filter((o) => moves.some((m) => m.obligationId === o.id))
        .map((o) => ({
          ...o,
          ...moves
            .filter((m) => m.obligationId === o.id)
            .reduce(
              (s, m) => ({
                confirmed: s.confirmed + m.confirmedDelta,
                settled: s.settled + m.settledDelta,
                awaiting: s.awaiting + m.awaitingDelta,
              }),
              { confirmed: 0, settled: 0, awaiting: 0 },
            ),
        }));
    }
    const ids = [...new Set(all.map((o) => o.documentId))];
    const [drivers, branches, dispatches, transfers] = await Promise.all([
      db.driver.findMany({ where: { branchId: actor.branchId } }),
      db.branch.findMany(),
      db.dispatch.findMany({
        where: { id: { in: ids } },
        include: { driver: true, vehicle: true },
      }),
      db.transfer.findMany({ where: { id: { in: ids } } }),
    ]);
    const driverMap = new Map(drivers.map((d) => [d.id, d])),
      branchMap = new Map(branches.map((d) => [d.id, d])),
      docs = new Map<string, any>([...dispatches, ...transfers].map((d) => [d.id, d]));
    const range = period(q);
    return all
      .filter((o) => {
        const date = docs.get(o.documentId)?.date || o.createdAt;
        return (!range?.gte || date >= range.gte) && (!range?.lte || date <= range.lte);
      })
      .map((o) => {
        const doc = docs.get(o.documentId),
          r = enrichedObligation(
            o,
            driverMap,
            branchMap,
            docs,
            q.asOf ? new Date(q.asOf) : new Date(),
          );
        const reserved = o.allocations.reduce((s, a) => s + a.good + a.damaged, 0);
        return {
          ...r,
          creditorId: o.branchId,
          partyId: outbound ? o.branchId : o.counterpartyId,
          counterparty: outbound ? branchMap.get(o.branchId)?.name : r.counterparty,
          carrier: driverMap.get(o.counterpartyId)?.carrier || '',
          reserved,
          free: Math.max(0, r.pending - reserved),
          vehicleId: doc?.vehicleId,
        };
      })
      .filter((o) => (q.open === 'true' ? o.pending > 0 || o.awaiting > 0 : true))
      .filter((o) => (q.overdue === 'true' ? o.overdue : true))
      .filter((o) => !q.driverId || o.counterpartyId === q.driverId)
      .filter((o) => !q.vehicleId || o.vehicleId === q.vehicleId)
      .filter(
        (o) => !q.carrier || o.carrier.toLowerCase().includes(String(q.carrier).toLowerCase()),
      );
  }
  async list(actor: Actor, type: string, q: any) {
    const p = pagination(q),
      search = String(q.q || '').slice(0, 200);
    let where: any = { branchId: actor.branchId };
    const mode = 'insensitive' as const;
    if (type === 'dispatches') {
      authorize(actor, 'dispatches');
      where = {
        ...where,
        date: period(q),
        ...(q.driverId ? { driverId: q.driverId } : {}),
        ...(q.vehicleId ? { vehicleId: q.vehicleId } : {}),
      };
      if (search)
        where.OR = [
          { code: { contains: search, mode } },
          { document: { contains: search, mode } },
          { driver: { name: { contains: search, mode } } },
          { vehicle: { plate: { contains: search, mode } } },
        ];
      if (q.status) where.status = q.status;
      if (q.open === 'true') where.status = { notIn: ['CLOSED', 'CANCELLED', 'REVERSED'] };
      if (q.carrier) where.driver = { carrier: { contains: String(q.carrier), mode } };
      if (q.palletTypeId) where.items = { some: { palletTypeId: q.palletTypeId } };
      if (q.overdue === 'true')
        where.AND = [
          { dueDate: { lt: new Date() } },
          { status: { notIn: ['CLOSED', 'CANCELLED', 'REVERSED'] } },
        ];
      const [rows, total, obs] = await Promise.all([
        db.dispatch.findMany({
          where,
          ...p,
          include: { driver: true, vehicle: true, items: { include: { palletType: true } } },
          orderBy: {
            [q.sort === 'dueDate' ? 'dueDate' : 'date']: q.order === 'asc' ? 'asc' : 'desc',
          },
        }),
        db.dispatch.count({ where }),
        db.obligation.findMany({ where: { branchId: actor.branchId, kind: 'DRIVER' } }),
      ]);
      return {
        rows: rows.map((r) => {
          const o = obs.filter((o) => o.documentId === r.id);
          return {
            ...r,
            name: r.driver.name,
            plate: r.vehicle.plate,
            quantity: r.items.reduce((s, i) => s + i.quantity, 0),
            returned: o.reduce((s, o) => s + o.settled, 0),
            pending:
              r.status === 'REVERSED' ? 0 : o.reduce((s, o) => s + o.confirmed - o.settled, 0),
            overdue: r.dueDate < new Date() && o.some((o) => o.confirmed > o.settled),
          };
        }),
        total,
      };
    }
    if (type === 'transfers') {
      authorize(actor, 'transfers');
      where = {
        OR: [{ originId: actor.branchId }, { destinationId: actor.branchId }],
        date: period(q),
      };
      if (search)
        where.AND = [
          {
            OR: [
              { code: { contains: search, mode } },
              { rps: { contains: search, mode } },
              { driver: { contains: search, mode } },
              { trailer: { contains: search, mode } },
            ],
          },
        ];
      if (q.direction === 'sent') where.originId = actor.branchId;
      if (q.direction === 'received') where.destinationId = actor.branchId;
      if (q.status) where.status = q.status;
      if (q.palletTypeId) where.items = { some: { palletTypeId: q.palletTypeId } };
      if (q.open === 'true') where.status = { notIn: ['CLOSED', 'CANCELLED', 'REVERSED'] };
      const [rows, total, branches, obs] = await Promise.all([
        db.transfer.findMany({
          where,
          ...p,
          include: { items: { include: { palletType: true } } },
          orderBy: { date: 'desc' },
        }),
        db.transfer.count({ where }),
        db.branch.findMany(),
        db.obligation.findMany({
          where: {
            kind: 'BRANCH',
            OR: [{ branchId: actor.branchId }, { counterpartyId: actor.branchId }],
          },
        }),
      ]);
      return {
        rows: rows.map((r) => ({
          ...r,
          origin: branches.find((b) => b.id === r.originId)?.code,
          destination: branches.find((b) => b.id === r.destinationId)?.code,
          quantity: r.items.reduce((s, i) => s + i.quantity, 0),
          received: r.items.reduce((s, i) => s + i.received, 0),
          pending: obs
            .filter((o) => o.documentId === r.id)
            .reduce((s, o) => s + o.confirmed - o.settled, 0),
        })),
        total,
      };
    }
    const mapping: Record<
      string,
      { module: string; model: string; order?: any; include?: any; fields?: string[] }
    > = {
      drivers: {
        module: 'drivers',
        model: 'driver',
        fields: ['name', 'registration', 'carrier'],
        order: { name: 'asc' },
      },
      vehicles: {
        module: 'vehicles',
        model: 'vehicle',
        fields: ['plate', 'fleetCode'],
        order: { plate: 'asc' },
      },
      branches: {
        module: 'branches',
        model: 'branch',
        fields: ['name', 'code', 'city'],
        order: { code: 'asc' },
      },
      'pallet-types': {
        module: 'pallet-types',
        model: 'palletType',
        fields: ['name', 'code'],
        order: { code: 'asc' },
      },
      returns: {
        module: 'returns',
        model: 'returnDocument',
        fields: ['code', 'rps', 'driver'],
        include: { allocations: { include: { obligation: { include: { palletType: true } } } } },
      },
      jacks: {
        module: 'jacks',
        model: 'palletJack',
        fields: ['code', 'asset', 'responsible'],
        order: { code: 'asc' },
        include: { movements: { orderBy: { createdAt: 'desc' }, take: 20 } },
      },
      collections: {
        module: 'collections',
        model: 'collection',
        fields: ['subject', 'responsible'],
        include: { history: { orderBy: { createdAt: 'desc' } } },
      },
      compensations: { module: 'transfers', model: 'compensation' },
      maintenance: {
        module: 'jacks',
        model: 'maintenance',
        fields: ['code', 'responsible', 'notes'],
        include: { jack: true },
      },
      'stock-actions': { module: 'stock', model: 'stockAction' },
      'liability-adjustments': { module: 'stock', model: 'liabilityAdjustment' },
      discrepancies: { module: 'transfers', model: 'discrepancy' },
      adjustments: { module: 'stock', model: 'stockAdjustment' },
      history: { module: 'stock', model: 'stockMovement', include: undefined },
      audit: { module: 'audit', model: 'auditLog' },
      imports: { module: 'imports', model: 'importBatch' },
      users: {
        module: 'users',
        model: 'user',
        fields: ['name', 'email', 'username', 'registration'],
        order: { name: 'asc' },
        include: { branch: true, branches: { include: { branch: true } } },
      },
      notifications: { module: 'notifications', model: 'notification' },
    };
    const m = mapping[type];
    ensure(m, 'Módulo desconhecido.');
    authorize(actor, m.module);
    if (['branches', 'pallet-types'].includes(type)) where = {};
    if (type === 'users' && actor.role === 'SUPERADMIN') where = {};
    const pendingUsers = type === 'users' ? { ...where, pendingApproval: true } : undefined;
    if (pendingUsers && q.approval === 'pending') where.pendingApproval = true;
    if (type === 'notifications')
      where = { branchId: actor.branchId, userId: actor.id, archived: false, NOT:{link:{startsWith:'/stock'}} };
    if (type === 'returns') {
      where = {
        OR: [
          { branchId: actor.branchId },
          { creditorId: actor.branchId },
          { senderId: actor.branchId },
        ],
        date: period(q),
      };
      if (q.direction) where.direction = q.direction;
      if (q.kind) where.kind = q.kind;
      if (q.counterpartyId) where.counterpartyId = q.counterpartyId;
      if (q.palletTypeId)
        where.allocations = { some: { obligation: { palletTypeId: q.palletTypeId } } };
    }
    if (search && m.fields)
      where.AND = [
        {
          OR: [
            ...m.fields.map((f) => ({ [f]: { contains: search, mode } })),
            ...(type === 'maintenance'
              ? [
                  {
                    jack: {
                      OR: ['code', 'asset'].map((f) => ({ [f]: { contains: search, mode } })),
                    },
                  },
                ]
              : []),
          ],
        },
      ];
    if (q.status) where.status = q.status;
    if (
      [
        'history',
        'audit',
        'collections',
        'maintenance',
        'stock-actions',
        'liability-adjustments',
        'imports',
        'adjustments',
        'discrepancies',
      ].includes(type)
    )
      where.createdAt = period(q);
    if (type === 'returns' && q.received === 'true') {
      delete where.date;
      where.receivedAt = period(q);
    }
    if (type === 'jacks' && q.unavailable === 'true') where.status = { not: 'AVAILABLE' };
    if (type === 'history') {
      delete where.createdAt;
      where.effectiveAt = period(q);
      if (q.palletTypeId) where.palletTypeId = q.palletTypeId;
      if (q.location) where.location = q.location;
    }
    if (type === 'maintenance' && q.jackId) where.jackId = q.jackId;
    if (type === 'jacks' && q.equipment) where.id = q.equipment;
    if (q.active === 'true' && ['drivers', 'vehicles', 'branches', 'pallet-types'].includes(type))
      where.active = true;
    const model = (db as any)[m.model];
    const [rows, total, pendingCount] = await Promise.all([
      model.findMany({
        where,
        ...p,
        include: m.include,
        orderBy: m.order || { createdAt: 'desc' },
      }),
      model.count({ where }),
      pendingUsers ? db.user.count({ where: pendingUsers }) : undefined,
    ]);
    return {
      rows: rows.map((r: any) => {
        if (type === 'users') {
          return { ...safeUser(r), branchIds: r.branches.map((g: any) => g.branchId) };
        }
        if (type === 'imports') {
          const { rows, ...safe } = r;
          return safe;
        }
        return r;
      }),
      total,
      ...(pendingUsers ? { pendingCount } : {}),
    };
  }
  async stock(actor: Actor) {
    authorize(actor, 'stock');
    return db.stockBalance.findMany({
      where: { branchId: actor.branchId },
      include: { palletType: true },
      orderBy: { palletType: { name: 'asc' } },
    });
  }
  async branchBalances(actor: Actor, asOf?: string, palletTypeId?: string) {
    return computeBalances(actor, asOf, palletTypeId);
  }
  async dashboard(actor: Actor, q: any) {
    return computeDashboard(actor, q);
  }
}
