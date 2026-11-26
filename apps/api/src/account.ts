import { Controller, Get, Post, Body, Req } from '@nestjs/common';
import { z } from 'zod';
import argon2 from 'argon2';
import QRCode from 'qrcode';
import * as OTPAuth from 'otpauth';
import { db, transaction } from './db';
import { ensure, parse, uuid } from './validation';
import { audit } from './ledger';
import { rateLimit } from './auth';
import {towerPreferenceSchema} from './ssa/tower-preferences';
import { encryptSecret, decryptSecret, totp, validateTotp } from './mfa';
export const notificationKinds = [
  'transfer',
  'return',
  'discrepancy',
  'due',
  'overdue',
  'stock',
  'adjustment',
  'maintenance',
  'collection',
  'access',
] as const;
export const preferenceSchema = z.object({
  sidebarCollapsed:z.boolean().default(false),
  navigationGroups:z.array(z.string().max(80)).max(30).default([]),
  tower:towerPreferenceSchema.default(towerPreferenceSchema.parse({})),
  theme: z.enum(['light', 'dark', 'system']).default('light'),
  pageSize: z.union([z.literal(20), z.literal(50), z.literal(100)]).default(20),
  notifications: z
    .object({
      enabled: z.boolean().default(true),
      kinds: z.array(z.enum(notificationKinds)).default([...notificationKinds]),
      intervalMinutes: z.number().int().min(1).max(1440).default(5),
    })
    .default({ enabled: true, kinds: [...notificationKinds], intervalMinutes: 5 }),
});
export function preferences(input: any) {
  return preferenceSchema.parse(input || {});
}
@Controller('account')
export class PersonalController {
  @Get('branches') async branches(@Req() r: any) {
    return db.branch.findMany({
      where: {
        active: true,
        ...(r.actor.role === 'SUPERADMIN'
          ? {}
          : {
              OR: [
                { id: r.actor.homeBranchId || r.actor.branchId },
                { grants: { some: { userId: r.actor.id } } },
              ],
            }),
      },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, city: true, state: true },
    });
  }
  @Post('branch') async branch(@Req() r: any, @Body() input: any) {
    const { branchId } = parse(z.object({ branchId: uuid }), input);
    const available = await this.branches(r);
    ensure(
      available.some((b) => b.id === branchId),
      'Filial não autorizada para sua conta.',
    );
    await transaction(async (tx) => {
      await tx.session.update({ where: { id: r.session.id }, data: { branchId } });
      await audit(tx, r.actor, 'BRANCH_CONTEXT', 'account', branchId, { branchId });
    });
    return { ok: true };
  }
  @Get('preferences') getPreferences(@Req() r: any) {
    return preferences(r.actor.preferences);
  }
  @Post('preferences') async setPreferences(@Req() r: any, @Body() input: any) {
    const updates = parse(preferenceSchema.partial(), input);
    return transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM users WHERE id=${r.actor.id}::uuid FOR UPDATE`;
      const current=await tx.user.findUniqueOrThrow({where:{id:r.actor.id}});
      const data=preferenceSchema.parse({...preferences(current.preferences),...updates});
      await tx.user.update({where:{id:r.actor.id},data:{preferences:data}});
      return data;
    });
  }
  @Post('mfa/setup') async setup(@Req() r: any, @Body() input: any) {
    rateLimit(`mfa:${r.actor.id}`, 8);
    const data = parse(z.object({ password: z.string().max(128) }), input);
    const user = await db.user.findUniqueOrThrow({ where: { id: r.actor.id } });
    ensure(await argon2.verify(user.passwordHash, data.password), 'Senha atual incorreta.');
    ensure(!user.mfaSecret, 'A autenticação multifator já está ativa.');
    const secret = new OTPAuth.Secret({ size: 20 }).base32;
    await db.user.update({
      where: { id: user.id },
      data: { mfaPendingSecret: encryptSecret(secret) },
    });
    const uri = totp(secret, user.email).toString();
    return { qr: await QRCode.toDataURL(uri), secret };
  }
  @Post('mfa/confirm') async confirm(@Req() r: any, @Body() input: any) {
    rateLimit(`mfa:${r.actor.id}`, 8);
    const data = parse(z.object({ code: z.string() }), input);
    await transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: r.actor.id } });
      ensure(u.mfaPendingSecret && !u.mfaSecret, 'Inicie a configuração do autenticador.');
      const step = validateTotp(decryptSecret(u.mfaPendingSecret), data.code);
      await tx.user.update({
        where: { id: u.id },
        data: { mfaSecret: u.mfaPendingSecret, mfaPendingSecret: null, mfaLastStep: step },
      });
      await tx.session.deleteMany({ where: { userId: u.id, id: { not: r.session.id } } });
      await audit(tx, r.actor, 'MFA_ENABLED', 'account', u.id);
    });
    return { ok: true };
  }
  @Post('mfa/disable') async disable(@Req() r: any, @Body() input: any) {
    rateLimit(`mfa:${r.actor.id}`, 8);
    const data = parse(z.object({ password: z.string().max(128), code: z.string() }), input);
    await transaction(async (tx) => {
      const u = await tx.user.findUniqueOrThrow({ where: { id: r.actor.id } });
      ensure(await argon2.verify(u.passwordHash, data.password), 'Senha atual incorreta.');
      ensure(u.mfaSecret, 'O autenticador não está ativo.');
      validateTotp(decryptSecret(u.mfaSecret), data.code, u.mfaLastStep);
      await tx.user.update({
        where: { id: u.id },
        data: { mfaSecret: null, mfaPendingSecret: null, mfaLastStep: null },
      });
      await tx.session.deleteMany({ where: { userId: u.id, id: { not: r.session.id } } });
      await audit(tx, r.actor, 'MFA_DISABLED', 'account', u.id);
    });
    return { ok: true };
  }
}
