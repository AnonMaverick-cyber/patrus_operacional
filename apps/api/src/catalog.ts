import { z } from 'zod';
import { db, transaction } from './db';
import { Actor, authorize, scope, can, safeUser, roles, modules, actions } from './access';
import { ensure, parse, text, uuid, validatePlate } from './validation';
import { allowedDomains, passwordHash, temporaryPassword } from './auth';
import { audit, critical, notify } from './ledger';
import { config } from './config';
import { ConflictException } from '@nestjs/common';

const entitySchemas: Record<string, z.ZodType> = {
  drivers: z.object({
    name: text.min(3),
    registration: text.default(''),
    carrier: text.default(''),
    phone: text.default(''),
    active: z.boolean().default(true),
  }),
  vehicles: z.object({
    plate: text.min(7).max(8),
    fleetCode: text.default(''),
    type: text.min(2).default('Caminhão'),
    brand: text.default(''),
    model: text.default(''),
    carrier: text.default(''),
    owner: text.default(''),
    category: text.default(''),
    notes: text.default(''),
    active: z.boolean().default(true),
  }),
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
    returnDays: z.number().int().min(1).max(365).default(7),
    active: z.boolean().default(true),
  }),
  'pallet-types': z.object({
    code: z.string().trim().toUpperCase().min(1).max(30),
    name: text.min(2),
    unit: text.default('UN'),
    dimensions: text.default(''),
    minimum: z.number().int().min(0).default(0),
    active: z.boolean().default(true),
    notes: text.default(''),
  }),
  jacks: z.object({
    code: text.min(1).max(50),
    asset: text.default(''),
    type: text.min(2).default('Manual'),
    brand: text.default(''),
    model: text.default(''),
    serial: text.default(''),
    capacity: z.number().int().positive().default(2000),
    location: text.min(2),
    responsible: text.default(''),
    condition: text.default('Bom'),
    maintenanceDue: z.coerce.date().nullable().optional(),
    notes: text.default(''),
  }),
};
const models: Record<string, string> = {
  drivers: 'driver',
  vehicles: 'vehicle',
  branches: 'branch',
  'pallet-types': 'palletType',
  jacks: 'palletJack',
};
export class Catalog {
  async save(actor: Actor, type: string, input: any, id?: string) {
    const schema = entitySchemas[type];
    ensure(schema, 'Cadastro não encontrado.');
    authorize(actor, type, id ? 'edit' : 'create');
    if (['branches', 'pallet-types'].includes(type))
      ensure(['SUPERADMIN', 'ADMIN'].includes(actor.role), 'Cadastro restrito à administração.');
    const data: any = parse(schema, input);
    if (type === 'vehicles') data.plate = validatePlate(data.plate);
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
      if (!['branches', 'pallet-types'].includes(type)) data.branchId = actor.branchId;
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
    for (const [permission, enabled] of Object.entries(data.permissions)) {
      const [m, a] = permission.split(':');
      ensure(
        (modules as readonly string[]).includes(m) && (actions as readonly string[]).includes(a),
        'Permissão desconhecida.',
      );
      ensure(!['arrive','unload','schedule','treat'].includes(a)||m==='operational','Ação exclusiva da operação logística.');
      if (enabled) ensure(can(actor, m, a), 'Você não pode conceder uma permissão que não possui.');
    }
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
      const { branchIds, version, ...fields } = data;
      const base = { ...fields, username: data.email.split('@')[0] };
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
    const user = await db.user.findUniqueOrThrow({ where: { id } });
    scope(actor, user.branchId);
    if (actor.role !== 'SUPERADMIN')
      ensure(!['ADMIN', 'SUPERADMIN'].includes(user.role), 'Conta administrativa protegida.');
    const password = temporaryPassword();
    const hashed = await passwordHash(password);
    await transaction(async (tx) => {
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
    });
    return { temporaryPassword: password, username: user.username };
  }
  async settings(actor: Actor) {
    authorize(actor, 'settings');
    return {
      domains: await allowedDomains(),
      policy: (await db.setting.findUnique({ where: { key: 'policy' } }))?.value || {
        settleDamaged: true,
        blockOverdueDrivers: false,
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
          settleDamaged: z.boolean(),
          blockOverdueDrivers: z.boolean(),
          agingBands: z
            .array(z.number().int().min(1).max(3650))
            .min(1)
            .max(10)
            .default([3, 7, 15, 30]),
          notifyBeforeDays: z.number().int().min(0).max(60).default(2),
          notificationIntervalMinutes: z.number().int().min(1).max(1440).default(5),
          retentionDays: z.number().int().min(30).max(3650).default(365),
          allowCorporateEmail: z.boolean().default(false),
        }),
      }),
      input,
    );
    ensure(actor.role === 'SUPERADMIN', 'Configurações globais exigem superadministrador.');
    ensure(
      data.policy.agingBands.every((v, i, a) => i === 0 || v > a[i - 1]),
      'As faixas de atraso devem estar em ordem crescente, sem repetição.',
    );
    await transaction(async (tx) => {
      for (const key of ['domains', 'policy'] as const) {
        const before = await tx.setting.findUnique({ where: { key } });
        await tx.setting.upsert({
          where: { key },
          create: { key, value: data[key] },
          update: { value: data[key] },
        });
        await audit(tx, actor, 'UPDATE', 'settings', key, data[key], before?.value);
      }
    });
    return data;
  }
  async jackMovement(actor: Actor, id: string, input: any, key: string) {
    authorize(actor, 'jacks', 'create');
    const data = parse(
      z.object({
        kind: z.enum(['WITHDRAW', 'RETURN', 'RETURN_DAMAGED', 'MAINTENANCE', 'RELEASE', 'TRANSFER', 'RETIRE']),
        responsible: text.min(2),
        location: text.min(2),
        destinationId: uuid.optional(),
        driverId: uuid.optional(), dispatchId: uuid.optional(), dueAt: z.coerce.date().optional(),
        condition: text.optional(),
        notes: text.default(''),
        checklist: z.object({
          wheels: z.boolean(),
          forks: z.boolean(),
          hydraulics: z.boolean(),
          clean: z.boolean(),
        }),
      }),
      input,
    );
    if (['RETIRE', 'TRANSFER', 'RELEASE'].includes(data.kind)) authorize(actor, 'jacks', 'approve');
    return critical(actor, key, { action: 'jack', id, data }, async (tx) => {
      const jack = await tx.palletJack.findUniqueOrThrow({ where: { id } });
      scope(actor, jack.branchId);
      ensure(jack.status !== 'RETIRED', 'Equipamento baixado.');
      const withdrawal = data.kind === 'WITHDRAW';
      const returning = ['RETURN','RETURN_DAMAGED'].includes(data.kind);
      const driverId = withdrawal ? data.driverId : jack.driverId;
      const driver = driverId ? await tx.driver.findFirstOrThrow({where:{id:driverId,branchId:jack.branchId,...(withdrawal?{active:true}:{})}}) : null;
      if (data.dispatchId) ensure(withdrawal && driver && await tx.dispatch.count({where:{id:data.dispatchId,branchId:jack.branchId,driverId:driver.id}}),'A saída deve pertencer ao motorista e à filial.');
      if (jack.withdrawnAt && !returning) ensure(false,'Registre a devolução antes de movimentar novamente a paleteira.');
      if (data.kind==='RETURN_DAMAGED') ensure(data.notes.trim().length>=5,'Descreva a avaria na devolução.');
      const map: Record<string, string> = {
        RETURN_DAMAGED:'DAMAGED',
        WITHDRAW: 'IN_USE',
        RETURN: 'AVAILABLE',
        MAINTENANCE: 'MAINTENANCE',
        RELEASE: 'AVAILABLE',
        TRANSFER: 'TRANSFER',
        RETIRE: 'RETIRED',
      };
      if (data.kind === 'WITHDRAW')
        ensure(jack.status === 'AVAILABLE', 'Equipamento indisponível para retirada.');
      if (returning)
        ensure(
          ['IN_USE', 'LOANED', 'TRANSFER','PENDING_RETURN','IN_TRANSIT'].includes(jack.status),
          'Equipamento não está em uso ou transferência.',
        );
      if (data.kind === 'RELEASE')
        ensure(jack.status === 'MAINTENANCE', 'Equipamento não está em manutenção.');
      if (['RETURN', 'RELEASE'].includes(data.kind))
        ensure(
          Object.values(data.checklist).every(Boolean),
          'Checklist reprovado. Encaminhe o equipamento para manutenção.',
        );
      if (data.kind === 'TRANSFER')
        ensure(
          data.destinationId &&
            data.destinationId !== jack.branchId &&
            (await tx.branch.findFirst({ where: { id: data.destinationId, active: true } })),
          'Selecione a filial destinatária.',
        );
      await tx.jackMovement.create({
        data: {
          jackId: id,
          branchId: actor.branchId,
          kind: data.kind, driverId: driver?.id, dispatchId: data.dispatchId, condition:data.condition || (data.kind==='RETURN_DAMAGED'?'Avariada':jack.condition),
          responsible: driver?.name || data.responsible,
          location: data.location,
          notes: data.notes,
          checklist: data.checklist,
          userId: actor.id,
        },
      });
      const updated = await tx.palletJack.update({
        where: { id },
        data: {
          status: map[data.kind], version:{increment:1},
          ...(withdrawal?{driverId:driver?.id,withdrawnAt:new Date(),dueAt:data.dueAt}:returning?{driverId:null,withdrawnAt:null,dueAt:null}:{}),
          condition: data.condition || (data.kind==='RETURN_DAMAGED'?'Avariada':jack.condition),
          location: data.location,
          responsible: withdrawal && driver ? driver.name : data.responsible,
          ...(data.kind === 'TRANSFER' ? { branchId: data.destinationId } : {}),
        },
      });
      await audit(tx, actor, data.kind, 'jacks', id, updated, jack);
      return updated;
    });
  }
  async collection(actor: Actor, input: any) {
    authorize(actor, 'collections', 'create');
    const data = parse(
      z.object({
        kind: z.enum(['DRIVER', 'BRANCH']),
        counterpartyId: uuid,
        obligationIds: z.array(uuid).min(1),
        responsible: text.min(2),
        nextDate: z.coerce.date().optional(),
        expectedDate: z.coerce.date().optional(),
      }),
      input,
    );
    return transaction(async (tx) => {
      const obs = await tx.obligation.findMany({
        where: {
          id: { in: data.obligationIds },
          branchId: actor.branchId,
          counterpartyId: data.counterpartyId,
          kind: data.kind,
        },
      });
      ensure(
        obs.length === new Set(data.obligationIds).size,
        'Obrigações incompatíveis com o responsável.',
      );
      ensure(
        obs.every((o) => o.confirmed > o.settled),
        'Selecione apenas pendências em aberto.',
      );
      const party =
        data.kind === 'DRIVER'
          ? await tx.driver.findUnique({ where: { id: data.counterpartyId } })
          : await tx.branch.findUnique({ where: { id: data.counterpartyId } });
      ensure(party, 'Responsável não encontrado.');
      const total = obs.reduce((s, o) => s + o.confirmed, 0),
        returned = obs.reduce((s, o) => s + o.settled, 0);
      const branch = await tx.branch.findUniqueOrThrow({ where: { id: actor.branchId } });
      const subject = `Pendência de devolução de paletes — ${branch.code} x ${party.name}`;
      const message = `Prezados,\n\nConforme nosso controle de movimentação de paletes, identificamos uma pendência de devolução referente aos envios realizados pela filial ${branch.code} — ${branch.name}.\n\nQuantidade enviada: ${total}.\nQuantidade devolvida: ${returned}.\nSaldo pendente: ${total - returned}.\n\nSolicitamos a verificação dos documentos relacionados no extrato e o retorno com a previsão de devolução dos paletes pendentes.\n\nAtenciosamente,\n${actor.name}\nPatrus Transportes — Filial ${branch.code}.`;
      const row = await tx.collection.create({
        data: {
          ...data,
          branchId: actor.branchId,
          subject,
          message,
          userId: actor.id,
          history: {
            create: {
              status: 'WAITING',
              note: 'Cobrança preparada. Envio externo não realizado.',
              userId: actor.id,
            },
          },
        },
      });
      await audit(tx, actor, 'CREATE', 'collections', row.id, {
        subject,
        obligationIds: data.obligationIds,
      });
      return row;
    });
  }
  async collectionUpdate(actor: Actor, id: string, input: any) {
    authorize(actor, 'collections', 'edit');
    const data = parse(
      z.object({
        status: z.enum([
          'WAITING',
          'SENT',
          'AWAITING_RESPONSE',
          'EXPECTED',
          'IN_TRANSIT',
          'PARTIAL',
          'RESOLVED',
        ]),
        note: text.min(3),
        nextDate: z.coerce.date().nullable().optional(),
        expectedDate: z.coerce.date().nullable().optional(),
      }),
      input,
    );
    return transaction(async (tx) => {
      const before = await tx.collection.findUniqueOrThrow({ where: { id } });
      scope(actor, before.branchId);
      if (data.status === 'RESOLVED') {
        const obs = await tx.obligation.findMany({
          where: { id: { in: before.obligationIds as string[] } },
        });
        ensure(
          obs.every((o) => o.confirmed === o.settled),
          'Há saldo pendente. Confirme as devoluções antes de resolver a cobrança.',
        );
      }
      const { note, ...fields } = data;
      const row = await tx.collection.update({
        where: { id },
        data: { ...fields, history: { create: { status: data.status, note, userId: actor.id } } },
      });
      await audit(
        tx,
        actor,
        'UPDATE',
        'collections',
        id,
        { status: data.status, note },
        { status: before.status },
      );
      return row;
    });
  }
}
