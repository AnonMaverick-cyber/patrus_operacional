import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  UnauthorizedException,
  BadRequestException,
  HttpCode,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { db, transaction } from './db';
import { config } from './config';
import { hashToken, safeUser } from './access';
import { ensure, parse } from './validation';
import { audit } from './ledger';
import { decryptSecret, validateTotp } from './mfa';
import { AttemptLimiter } from './rate-limit';

const attempts = new AttemptLimiter();
export function rateLimit(key: string, max = 10, window = 15 * 60000) {
  attempts.consume(key, max, window);
}
export function temporaryPassword() {
  return `P!${randomBytes(18).toString('base64url')}9a`;
}
export async function passwordHash(password: string) {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}
export function validatePassword(password: string) {
  ensure(
    password.length >= 12 &&
      password.length <= 128 &&
      /[a-z]/.test(password) &&
      /[A-Z]/.test(password) &&
      /\d/.test(password) &&
      /[^a-zA-Z0-9]/.test(password),
    'A senha deve ter 12 a 128 caracteres, maiúscula, minúscula, número e símbolo.',
  );
}
export async function allowedDomains() {
  const s = await db.setting.findUnique({ where: { key: 'domains' } });
  return (
    Array.isArray(s?.value)
      ? s.value
      : String(process.env.ALLOWED_EMAIL_DOMAINS || 'patrus.com.br').split(',')
  ).map((v) => String(v).trim().toLowerCase());
}

@Controller('auth')
export class AuthController {
  @Post('request-access')
  async requestAccess(@Body() input: unknown, @Req() req: Request) {
    rateLimit('request-access:' + req.ip, 8);
    const field = z.string().trim().min(1).max(120);
    const { branchCode, password, email, ...profile } = parse(z.object({
      name: field.min(3), registration: field, position: field.optional(), department: field.optional().default(''),
      email: z.email().max(200).transform(value => value.toLowerCase()),
      branchCode: field, password: z.string().max(128),
    }), input);
    validatePassword(password);
    ensure((await allowedDomains()).includes(email.split('@')[1]), 'Use um e-mail corporativo autorizado.');
    const branch = await db.branch.findFirst({ where: { code: branchCode.toUpperCase(), active: true } });
    ensure(branch, 'Confira o código da filial.');
    await db.user.createMany({ skipDuplicates: true, data: [{
      ...profile, email, username: email.split('@')[0], branchId: branch!.id,
      active: false, pendingApproval: true, mustChangePassword: false, role: 'VIEWER',
      passwordHash: await passwordHash(password),
    }] });
    return { received: true };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() input: any, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = z.object({
      username: z.string('Informe seu usuário ou e-mail.').trim().min(1,'Informe seu usuário ou e-mail.').max(200,'Informe um usuário ou e-mail com até 200 caracteres.'),
      password: z.string('Informe sua senha.').min(1,'Informe sua senha.').max(128,'A senha pode ter até 128 caracteres.'),
      code: z.string('Confira o código do autenticador.').max(6,'Confira o código do autenticador.').optional(),
    }, {error:'Informe seu usuário e senha.'}).safeParse(input);
    if (!result.success) throw new BadRequestException(result.error.issues[0].message);
    const data = result.data;
    const login = data.username.toLowerCase();
    rateLimit(`login:${req.ip}`, 100);
    rateLimit(`account:${login}`, 8);
    const user = await db.user.findFirst({
      where: { OR: [{ username: login }, { email: login }] },
      include: { branch: true, branches: { include: { branch: true } } },
    });
    const valid = user
      ? await argon2.verify(user.passwordHash, data.password).catch(() => false)
      : await argon2.hash('dummy', { type: argon2.argon2id }).then(() => false);
    if (
      !user ||
      !user.active ||
      !valid ||
      (user.mustChangePassword &&
        (!user.temporaryExpiresAt || user.temporaryExpiresAt < new Date()))
    ) {
      await db.auditLog.create({
        data: {
          branchId: user?.branchId,
          userId: user?.id,
          action: 'LOGIN_FAILED',
          module: 'auth',
        },
      });
      throw new UnauthorizedException(
        'Credenciais inválidas, conta indisponível ou senha temporária expirada.',
      );
    }
    if (req.cookies?.patrus_session)
      await db.session.deleteMany({ where: { id: hashToken(req.cookies.patrus_session) } });
    const token = randomBytes(32).toString('base64url');
    const csrf = randomBytes(32).toString('base64url');
    if (user.mfaSecret && !data.code)
      throw new UnauthorizedException({
        message: 'Informe o código do autenticador.',
        mfaRequired: true,
      });
    await transaction(async (tx) => {
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      ensure(
        current.active && current.passwordHash === user.passwordHash,
        'A conta foi alterada. Entre novamente.',
      );
      if (current.mfaSecret) {
        const step = validateTotp(
          decryptSecret(current.mfaSecret),
          data.code || '',
          current.mfaLastStep,
        );
        await tx.user.update({ where: { id: user.id }, data: { mfaLastStep: step } });
      }
      await tx.session.create({
        data: {
          id: hashToken(token),
          userId: user.id,
          csrf,
          expiresAt: new Date(Date.now() + config.sessionHours * 3600000),
          branchId: user.branchId,
        },
      });
    });
    res.cookie('patrus_session', token, {
      httpOnly: true,
      secure: config.secureCookie,
      sameSite: 'strict',
      maxAge: config.sessionHours * 3600000,
      path: '/',
    });
    await audit(db as any, user, 'LOGIN', 'auth', user.id);
    attempts.delete(`account:${login}`);
    return { user: safeUser(user), csrf };
  }
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (req.cookies?.patrus_session)
      await db.session.deleteMany({
        where: {
          id: hashToken(req.cookies.patrus_session),
          csrf: String(req.get('x-csrf-token') || ''),
        },
      });
    res.clearCookie('patrus_session', {
      path: '/',
      httpOnly: true,
      secure: config.secureCookie,
      sameSite: 'strict',
    });
    return { ok: true };
  }
  @Post('recover')
  @HttpCode(200)
  async recover(@Body() input: any, @Req() req: Request) {
    const data = parse(z.object({ email: z.email().max(200) }), input);
    rateLimit(`recover:${req.ip}`, 5);
    const user = await db.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (user?.active) {
      const token = randomBytes(32).toString('base64url');
      await transaction(async (tx) => {
        await tx.passwordReset.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await tx.passwordReset.create({
          data: {
            userId: user.id,
            tokenHash: hashToken(token),
            expiresAt: new Date(Date.now() + 3600000),
          },
        });
        const admins = await tx.user.findMany({
          where: { branchId: user.branchId, active: true, role: { in: ['ADMIN', 'SUPERADMIN'] } },
        });
        for (const admin of admins)
          await tx.notification.create({
            data: {
              branchId: user.branchId,
              userId: admin.id,
              key: `recovery-${user.id}-${Date.now()}`,
              title: 'Solicitação de recuperação de acesso',
              message: `${user.name} solicitou recuperação de senha.`,
              link: '/users',
            },
          });
      });
      if (process.env.SMTP_HOST && process.env.SMTP_FROM) {
        const transport = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: Number(process.env.SMTP_PORT) === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
        });
        try {
          await transport.sendMail({
            from: process.env.SMTP_FROM,
            to: user.email,
            subject: 'Patrus • Recuperação de acesso',
            text: `Acesse ${config.url}/?reset=${encodeURIComponent(token)} para criar uma nova senha. Este link expira em uma hora e só pode ser utilizado uma vez. Se você não solicitou, ignore a mensagem.`,
          });
        } catch {
          await db.auditLog.create({
            data: {
              branchId: user.branchId,
              userId: user.id,
              action: 'RECOVERY_DELIVERY_FAILED',
              module: 'auth',
            },
          });
        }
      }
    }
    return {
      message:
        'Se a conta estiver disponível, a solicitação será encaminhada pelo canal corporativo configurado ou ao administrador da filial.',
    };
  }
  @Post('reset')
  @HttpCode(200)
  async reset(@Body() input: any, @Req() req: Request) {
    rateLimit(`reset:${req.ip}`, 10);
    const data = parse(
      z.object({ token: z.string().min(32).max(200), password: z.string().max(128) }),
      input,
    );
    validatePassword(data.password);
    const hashed = await passwordHash(data.password);
    await transaction(async (tx) => {
      const token = await tx.passwordReset.findUnique({
        where: { tokenHash: hashToken(data.token) },
        include: { user: true },
      });
      ensure(
        token && !token.usedAt && token.expiresAt > new Date() && token.user.active,
        'Link inválido ou expirado.',
      );
      await tx.passwordReset.update({ where: { id: token.id }, data: { usedAt: new Date() } });
      await tx.user.update({
        where: { id: token.userId },
        data: { passwordHash: hashed, mustChangePassword: false, temporaryExpiresAt: null },
      });
      await tx.session.deleteMany({ where: { userId: token.userId } });
      await audit(tx, token.user, 'PASSWORD_RESET', 'auth', token.userId);
    });
    return { ok: true };
  }
}
@Controller()
export class AccountController {
  @Get('account') account(@Req() req: any) {
    return { user: safeUser(req.actor), csrf: req.session.csrf };
  }
  @Post('password')
  async change(@Req() req: any, @Body() input: any) {
    rateLimit(`password:${req.actor.id}`, 8);
    const data = parse(
      z.object({ current: z.string().max(128), password: z.string().max(128) }),
      input,
    );
    validatePassword(data.password);
    const user = await db.user.findUniqueOrThrow({ where: { id: req.actor.id } });
    ensure(await argon2.verify(user.passwordHash, data.current), 'Senha atual incorreta.');
    ensure(data.current !== data.password, 'A nova senha deve ser diferente da anterior.');
    if (user.mustChangePassword)
      ensure(
        user.temporaryExpiresAt && user.temporaryExpiresAt > new Date(),
        'Senha temporária expirada. Solicite redefinição.',
      );
    const hashed = await passwordHash(data.password);
    await transaction(async (tx) => {
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      ensure(
        current.active && current.passwordHash === user.passwordHash,
        'A conta foi alterada. Entre novamente.',
      );
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: hashed, mustChangePassword: false, temporaryExpiresAt: null },
      });
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.passwordReset.deleteMany({ where: { userId: user.id } });
      await audit(tx, req.actor, 'PASSWORD_CHANGE', 'auth', user.id);
    });
    return { ok: true, message: 'Senha alterada. Entre novamente com a nova senha.' };
  }
}
