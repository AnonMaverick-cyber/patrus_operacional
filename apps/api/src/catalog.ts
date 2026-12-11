import { z } from 'zod';
import { db, transaction } from './db';
import { Actor, authorize, scope, can, safeUser, roles, modules, actions } from './access';
import { ensure, parse, text, uuid } from './validation';
import { allowedDomains, passwordHash, temporaryPassword } from './auth';
import { audit } from './ledger';
import { config } from './config';
import { ConflictException } from '@nestjs/common';

const entitySchemas: Record<string, z.ZodType> = {
  branches: z.object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,10}$/),
    name: text.min(2),
    city: text.min(2),
    state: z.string().length(2),
    address: text.default(''),
    contact: text.default(''),
    email: z.union([z.email(), z.literal('')]).default(''),
    phone: text.default(''),
    active: z.boolean().default(true),
  }),
};
const models: Record<string, string> = {
  branches: 'branch',
};
export class Catalog {
  async save(actor: Actor, type: string, input: any, id?: string) {
    const schema = entitySchemas[type];
    ensure(schema, 'Cadastro não encontrado.');
    authorize(actor, type, id ? 'edit' : 'create');
    if (type === 'branches')
      ensure(['SUPERADMIN', 'ADMIN'].includes(actor.role), 'Cadastro restrito à administração.');
    const data: any = parse(schema, input);

    return transaction(async (tx) => {
      const model = (tx as any)[models[type]];
      const before = id ? await model.findUniqueOrThrow({ where: { id } }) : null;
      if (before && (!Number.isInteger(input.version) || input.version !== before.version))
        throw new ConflictException(
          'Registro alterado por outro usuário. Atualize a tela antes de salvar.',
        );
      if (before?.branchId) scope(actor, before.branchId);
      if (before && type === 'branches')
        ensure(
          actor.role === 'SUPERADMIN' || before.id === actor.branchId,
          'Somente o superadministrador pode alterar outras filiais.',
        );

      const row = id
        ? await model.update({
            where: { id, version: before.version },
            data: { ...data, version: { increment: 1 } },
          })
        : await model.create({ data });
      await audit(tx, actor, id ? 'UPDATE' : 'CREATE', type, row.id, row, before);
      return row;
    });
  }
  async user(actor: Actor, input: any, id?: string) {
    authorize(actor, 'users', 'users');
    const data = parse(
      z.object({
        name: text.min(3),
        email: z
          .email()
          .max(200)
          .transform((s) => s.toLowerCase()),
        branchId: uuid,
        role: z.enum(['SUPERADMIN', 'ADMIN', 'SUPERVISOR', 'OPERATOR', 'CHECKER', 'DISTRIBUTION', 'SCHEDULER', 'VIEWER', 'MONITOR']),
        registration: text.default(''),
        position: text.default(''),
        department: text.default('Operacional'),
        active: z.boolean().default(true),
        permissions: z.record(z.string(), z.boolean()).default({}),
        version: z.number().int().optional(),
        branchIds: z.array(uuid).max(100).optional(),
      }),
      input,
    );
    if (actor.role !== 'SUPERADMIN') {
      ensure(
        !data.branchIds?.some((b) => b !== data.branchId),
        'Somente o superadministrador concede acesso a outras filiais.',
      );
      scope(actor, data.branchId);
      ensure(
        !['ADMIN', 'SUPERADMIN'].includes(data.role),
        'Apenas o superadministrador gerencia administradores.',
      );
    }
    ensure(
      (await allowedDomains()).includes(data.email.split('@')[1]),
      'Domínio de e-mail não autorizado.',
    );
    const password = id ? null : temporaryPassword();
    const hashed = password ? await passwordHash(password) : null;
    return transaction(async (tx) => {
      const before = id ? await tx.user.findUniqueOrThrow({ where: { id } }) : null;
      if (before && data.version !== before.version)
        throw new ConflictException('Usuário alterado por outro administrador. Atualize a lista.');
      if (before) {
        scope(actor, before.branchId);
        if (before.pendingApproval) ensure(['ADMIN', 'SUPERADMIN'].includes(actor.role), 'Aprovação restrita à administração.');
        if (actor.role !== 'SUPERADMIN')
          ensure(!['ADMIN', 'SUPERADMIN'].includes(before.role), 'Conta administrativa protegida.');
        ensure(before.id !== actor.id || data.active, 'Você não pode desativar sua própria conta.');
        if (
          before.active &&
          before.role === 'SUPERADMIN' &&
          (!data.active || data.role !== 'SUPERADMIN')
        )
          ensure(
            (await tx.user.count({
              where: { active: true, role: 'SUPERADMIN', id: { not: before.id } },
            })) > 0,
            'Mantenha ao menos um superadministrador ativo.',
          );
      }
      // Keep retired module grants already stored on accounts from earlier releases.
      const previous = (before?.permissions ?? {}) as Record<string, boolean>;
      const known = (name: string) => (modules as readonly string[]).includes(name);
      const legacy = Object.fromEntries(Object.entries(previous).filter(([key]) => !known(key.split(':')[0]) || key === 'operational:schedule'));
      for (const [permission, enabled] of Object.entries(data.permissions)) {
        const [m, a] = permission.split(':');
        if (Object.hasOwn(legacy,permission) && legacy[permission] === enabled) continue;
        ensure(
          (modules as readonly string[]).includes(m) && (actions as readonly string[]).includes(a),
          'Permissão desconhecida.',
        );
        ensure(!['arrive','unload','treat'].includes(a)||m==='operational','Ação exclusiva da operação logística.');
        if (enabled) ensure(can(actor, m, a), 'Você não pode conceder uma permissão que não possui.');
      }
      const { branchIds, version, ...fields } = data;
      const base = { ...fields, permissions: { ...legacy, ...fields.permissions }, username: data.email.split('@')[0] };
      const user = id
        ? await tx.user.update({
            where: { id, version },
            data: { ...base, ...(base.active ? { pendingApproval: false } : {}), version: { increment: 1 } },
          })
        : await tx.user.create({
            data: {
              ...base,
              passwordHash: hashed!,
              temporaryExpiresAt: new Date(Date.now() + config.temporaryHours * 3600000),
              createdBy: actor.id,
            },
          });
      const grants = [...new Set([data.branchId, ...(branchIds || [])])];
      ensure(
        (await tx.branch.count({ where: { id: { in: grants }, active: true } })) === grants.length,
        'Há filiais inexistentes ou inativas na seleção.',
      );
      await tx.userBranch.deleteMany({ where: { userId: user.id } });
      await tx.userBranch.createMany({
        data: grants.map((branchId) => ({ userId: user.id, branchId })),
      });
      if (id) await tx.session.deleteMany({ where: { userId: id } });
      await audit(
        tx,
        actor,
        id ? 'UPDATE' : 'CREATE',
        'users',
        user.id,
        safeUser(user),
        before ? safeUser(before) : undefined,
      );
      return { user: safeUser(user), ...(password ? { temporaryPassword: password } : {}) };
    });
  }
  async resetUser(actor: Actor, id: string) {
    authorize(actor, 'users', 'users');
    const password = temporaryPassword();
    const hashed = await passwordHash(password);
    const username = await transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id } });
      scope(actor, user.branchId);
      if (actor.role !== 'SUPERADMIN')
        ensure(!['ADMIN', 'SUPERADMIN'].includes(user.role), 'Conta administrativa protegida.');
      await tx.user.update({
        where: { id },
        data: {
          passwordHash: hashed,
          mustChangePassword: true,
          temporaryExpiresAt: new Date(Date.now() + config.temporaryHours * 3600000),
        },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await tx.passwordReset.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await audit(tx, actor, 'RESET_ACCESS', 'users', id);
      return user.username;
    });
    return { temporaryPassword: password, username };
  }
  async settings(actor: Actor) {
    authorize(actor, 'settings');
    return {
      domains: await allowedDomains(),
      policy: (await db.setting.findUnique({ where: { key: 'policy' } }))?.value || {
        notificationIntervalMinutes: 5,
        retentionDays: 365,
      },
      roles,
      modules,
      actions,
    };
  }
  async updateSettings(actor: Actor, input: any) {
    authorize(actor, 'settings', 'edit');
    const data = parse(
      z.object({
        domains: z
          .array(
            z
              .string()
              .trim()
              .toLowerCase()
              .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
          )
          .min(1)
          .max(20),
        policy: z.object({
          notificationIntervalMinutes: z.number().int().min(1).max(1440).default(5),
          retentionDays: z.number().int().min(30).max(3650).default(365),
        }),
      }),
      input,
    );
    ensure(actor.role === 'SUPERADMIN', 'Configurações globais exigem superadministrador.');
    await transaction(async (tx) => {
      for (const key of ['domains', 'policy'] as const) {
        const before = await tx.setting.findUnique({ where: { key } });
        const value = key === 'policy' ? { ...(before?.value as object), ...data.policy } : data.domains;
        await tx.setting.upsert({
          where: { key },
          create: { key, value },
          update: { value },
        });
        await audit(tx, actor, 'UPDATE', 'settings', key, value, before?.value);
      }
    });
    return data;
  }
}
