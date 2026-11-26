import { db } from './db';
import { Actor, can } from './access';
import { preferences } from './account';
const day = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
export async function syncNotifications(actor?: Actor) {
  const users = await db.user.findMany({
    where: { active: true, ...(actor ? { id: actor.id } : {}) },
    include: { branches: true },
  });
  const policy: any = (await db.setting.findUnique({ where: { key: 'policy' } }))?.value || {};
  for (const user of users) {
    const pref = preferences(user.preferences);
    if (!pref.notifications.enabled) continue;
    const checkpoint = await db.setting.findUnique({ where: { key: `notify:${user.id}` } });
    const last = checkpoint?.value as string | undefined;
    if (!actor && last && Date.now() - +new Date(last) < pref.notifications.intervalMinutes * 60000)
      continue;
    const ids =
      user.role === 'SUPERADMIN'
        ? (await db.branch.findMany({ where: { active: true }, select: { id: true } })).map(
            (b) => b.id,
          )
        : [...new Set([user.branchId, ...user.branches.map((g) => g.branchId)])];
    const [
      obs,
      transfers,
      returns,
      maintenance,
      collections,
      discrepancies,
    ] = await Promise.all([
      db.obligation.findMany({
        where: { branchId: { in: ids }, status: { notIn: ['CLOSED', 'REVERSED'] } },
      }),
      db.transfer.findMany({
        where: {
          OR: [{ originId: { in: ids } }, { destinationId: { in: ids } }],
          status: 'IN_TRANSIT',
        },
      }),
      db.returnDocument.findMany({ where: { creditorId: { in: ids }, status: 'IN_TRANSIT' } }),
      db.maintenance.findMany({
        where: {
          branchId: { in: ids },
          status: { notIn: ['COMPLETED', 'CANCELLED'] },
          dueDate: {
            lte: new Date(Date.now() + Number(policy.notifyBeforeDays || 2) * 86400000),
          },
        },
        include: { jack: true },
      }),
      db.collection.findMany({
        where: {
          branchId: { in: ids },
          status: { not: 'RESOLVED' },
          nextDate: { lte: new Date() },
        },
      }),
      db.discrepancy.findMany({ where: { branchId: { in: ids }, status: 'OPEN' } }),
    ]);
    const emit = async (
      branchId: string,
      kind: string,
      key: string,
      title: string,
      message: string,
      link: string,
      module: string,
    ) => {
      if (!pref.notifications.kinds.includes(kind as any) || !can({ ...user, branchId }, module))
        return;
      await db.notification.upsert({
        where: { userId_key: { userId: user.id, key: `${kind}:${key}:${day()}` } },
        create: { branchId, userId: user.id, key: `${kind}:${key}:${day()}`, title, message, link },
        update: {},
      });
    };
    for (const o of obs)
      if (o.confirmed > o.settled) {
        const overdue = o.dueDate < new Date();
        if (overdue || +o.dueDate - Date.now() <= Number(policy.notifyBeforeDays ?? 2) * 86400000)
          await emit(
            o.branchId,
            overdue ? 'overdue' : 'due',
            o.id,
            overdue ? 'Prazo de devolução vencido' : 'Devolução próxima do vencimento',
            `${o.confirmed - o.settled} paletes aguardam devolução.`,
            o.kind === 'DRIVER' ? '/pending' : '/balances',
            o.kind === 'DRIVER' ? 'dispatches' : 'transfers',
          );
      }
    for (const t of transfers)
      await emit(
        ids.includes(t.destinationId) ? t.destinationId : t.originId,
        'transfer',
        t.id,
        'Transferência aguardando confirmação',
        `RPS ${t.rps} aguardando conferência.`,
        '/transfers?status=IN_TRANSIT',
        'transfers',
      );
    for (const r of returns)
      await emit(
        r.creditorId!,
        'return',
        r.id,
        'Retorno aguardando conferência',
        `${r.code} está em trânsito.`,
        '/returns?status=IN_TRANSIT',
        'returns',
      );
    for (const m of maintenance)
      await emit(
        m.branchId,
        'maintenance',
        m.id,
        'Manutenção programada',
        `${m.jack.code}: ordem ${m.code}, responsável ${m.responsible}.`,
        '/maintenance',
        'jacks',
      );
    for (const d of discrepancies)
      await emit(
        d.branchId,
        'discrepancy',
        d.id,
        'RPS com divergência',
        `${d.quantity} paletes em investigação: ${d.reason}`,
        '/discrepancies',
        'transfers',
      );
    for (const c of collections)
      if (c.responsible === user.name || c.userId === user.id)
        await emit(
          c.branchId,
          'collection',
          c.id,
          'Cobrança programada',
          c.subject,
          '/collections',
          'collections',
        );
    await db.setting.upsert({
      where: { key: `notify:${user.id}` },
      create: { key: `notify:${user.id}`, value: new Date().toISOString() },
      update: { value: new Date().toISOString() },
    });
  }
  return { ok: true };
}
