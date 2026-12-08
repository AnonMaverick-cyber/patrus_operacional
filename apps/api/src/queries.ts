import { visibleNotifications } from './notifications-controller';
import { db } from './db';
import { Actor, authorize, safeUser } from './access';
import { ensure } from './validation';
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
export class Queries {
  async list(actor: Actor, type: string, q: any) {
    const p = pagination(q),
      search = String(q.q || '').slice(0, 200);
    let where: any = { branchId: actor.branchId };
    const mode = 'insensitive' as const;
    const mapping: Record<
      string,
      { module: string; model: string; order?: any; include?: any; fields?: string[] }
    > = {
      branches: {
        module: 'branches',
        model: 'branch',
        fields: ['name', 'code', 'city'],
        order: { code: 'asc' },
      },
      audit: { module: 'audit', model: 'auditLog', fields: ['action','module','recordId','justification'] },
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
    if (type === 'branches') where = {};
    if (type === 'users' && actor.role === 'SUPERADMIN') where = {};
    const pendingUsers = type === 'users' ? { ...where, pendingApproval: true } : undefined;
    if (pendingUsers && q.approval === 'pending') where.pendingApproval = true;
    if (type === 'notifications')
      where = { branchId: actor.branchId, userId: actor.id, archived: false, ...visibleNotifications };
    if(search && m.fields)where.OR=m.fields.map(field=>({[field]:{contains:search,mode}}));
    if(type==='audit'){
      where.createdAt=period(q);
      if(q.action)where.action=String(q.action).slice(0,80);
      if(q.module)where.module=String(q.module).slice(0,80);
    }
    if(type==='branches' && q.active==='true')where.active=true;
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
    const auditUsers = type==='audit' ? await db.user.findMany({
      where:{id:{in:[...new Set(rows.map((row:any)=>row.userId).filter(Boolean))] as string[]}},
      select:{id:true,name:true},
    }) : [];
    const userNames=new Map(auditUsers.map(user=>[user.id,user.name]));
    return {
      rows: rows.map((r: any) => {
        if (type === 'users') {
          return { ...safeUser(r), branchIds: r.branches.map((g: any) => g.branchId) };
        }
        return type==='audit'?{...r,userName:r.userId?(userNames.get(r.userId)||'Usuário não disponível'):null}:r;
      }),
      total,
      ...(pendingUsers ? { pendingCount } : {}),
    };
  }
}
