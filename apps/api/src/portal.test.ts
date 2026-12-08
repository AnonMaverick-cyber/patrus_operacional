import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set('schema', 'patrus_test');
process.env.DATABASE_URL = url.toString();
process.env.STORAGE_PATH = path.join(process.env.PATRUS_TEST_ROOT!, 'portal-storage');
const { db } = await import('./db');
const { Catalog } = await import('./catalog');
const { passwordHash, rateLimit } = await import('./auth');
const { createApp } = await import('./main');
const { totp } = await import('./mfa');
const catalog = new Catalog();
let app: any,
  base: string,
  hashed: string,
  actor: any,
  branch: any,
  other: any,
  driver: any,
  vehicle: any,
  type: any,
  index = 0;
const secret = `T!${randomUUID()}a9`;
const id = () => randomUUID();
let fixtureTime = new Date();
const due = () => new Date(+fixtureTime + 7 * 86400000);
async function http(
  route: string,
  body?: any,
  auth?: { cookie: string; csrf: string },
  method?: string,
) {
  const response = await fetch(base + route, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      'content-type': 'application/json',
      ...(auth ? { cookie: auth.cookie, 'x-csrf-token': auth.csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { response, data: await response.json() };
}
async function login(user = actor, password = secret) {
  const r = await http('/auth/login', { username: user.username, password });
  return {
    result: r,
    cookie: r.response.headers.get('set-cookie')?.split(';')[0] || '',
    csrf: r.data.csrf,
  };
}
beforeAll(async () => {
  expect(new URL(process.env.DATABASE_URL!).searchParams.get('schema')).toBe('patrus_test');
  const migration = spawnSync(
    process.execPath,
    [path.resolve('../../node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    { cwd: process.cwd(), env: process.env, encoding: 'utf8' },
  );
  if (migration.status !== 0) throw new Error(migration.stdout + migration.stderr);
  const tables = await db.$queryRawUnsafe<{ tablename: string }[]>(
    "SELECT tablename FROM pg_tables WHERE schemaname='patrus_test' AND tablename <> '_prisma_migrations'",
  );
  if (tables.length)
    await db.$executeRawUnsafe(
      'TRUNCATE TABLE ' +
        tables.map((t) => '"patrus_test"."' + t.tablename + '"').join(',') +
        ' CASCADE',
    );
  hashed = await passwordHash(secret);
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}/api`;
}, 60000);
beforeEach(async () => {
  fixtureTime = new Date();
  const tag = `T${Date.now().toString(36)}${index++}`.toUpperCase();
  branch = await db.branch.create({
    data: { code: tag, name: 'UNIDADE DE TESTE', city: 'Teste', state: 'BA' },
  });
  other = await db.branch.create({
    data: { code: `${tag}B`, name: 'FILIAL FICTÍCIA DE TESTE', city: 'Teste', state: 'BA' },
  });
  actor = await db.user.create({
    data: {
      name: 'Administrador de teste',
      email: `${tag.toLowerCase()}@patrus.com.br`,
      username: tag.toLowerCase(),
      branchId: branch.id,
      role: 'SUPERADMIN',
      passwordHash: hashed,
      mustChangePassword: false,
    },
  });
  driver = await db.driver.create({
    data: { branchId: branch.id, name: 'MOTORISTA FICTÍCIO DE TESTE' },
  });
  vehicle = await db.vehicle.create({
    data: { branchId: branch.id, plate: `TST1A${String(index).padStart(2, '0')}` },
  });
  type = await db.palletType.create({ data: { code: tag, name: 'PALETE DE TESTE' } });
  await db.setting.upsert({
    where: { key: 'policy' },
    create: { key: 'policy', value: { settleDamaged: true } },
    update: { value: { settleDamaged: true } },
  });
});
it('protege e confirma o reset das bases operacionais', async () => {
  const auth = await login();
  const confirmation = 'LIMPAR TODAS AS BASES';
  await db.user.update({ where: { id: actor.id }, data: { role: 'ADMIN' } });
  expect((await http('/system/reset', { confirmation }, auth)).response.status).toBe(403);
  await db.user.update({ where: { id: actor.id }, data: { role: 'SUPERADMIN' } });
  expect((await http('/system/reset', { confirmation: '' }, auth)).response.ok).toBe(false);
  expect(await db.driver.count({ where: { id: driver.id } })).toBe(1);
  expect((await http('/system/reset', { confirmation }, auth)).response.ok).toBe(true);
  expect(await db.driver.count()).toBe(0);
  expect(await db.user.count({ where: { id: actor.id } })).toBe(1);
  expect(await db.auditLog.count({ where: { userId: actor.id, action: 'DATABASE_RESET' } })).toBe(1);
});
it('libera o cadastro solicitado somente após aprovação administrativa', async () => {
  const email = 'novo' + Date.now() + '@patrus.com.br';
  const profile = { email, name: 'Colaborador novo', registration: '123' };
  const request = await http('/auth/request-access', { ...profile, branchCode: branch.code, password: secret, role: 'SUPERADMIN' });
  expect(request.response.ok).toBe(true);
  const account = await db.user.findUniqueOrThrow({ where: { email } });
  expect(account).toMatchObject({ pendingApproval: true, active: false, role: 'VIEWER' });
  expect((await http('/auth/login', { username: email, password: secret })).response.ok).toBe(false);
  const auth = await login();
  const approval = await http('/users/' + account.id, { ...profile, branchId: branch.id, active: true, role: 'OPERATOR', version: account.version }, auth, 'PATCH');
  expect(approval.response.ok).toBe(true);
  expect((await http('/auth/login', { username: email, password: secret })).response.ok).toBe(true);
});
describe('API request limits', () => {
  it('allows frontend requests while keeping the API limit enforced', async () => {
    const isolated = await createApp();
    try {
      await isolated.listen(0, '::1');
      const origin = `http://[::1]:${isolated.getHttpServer().address().port}`;
      for (let i = 0; i < 600; i++) rateLimit('api:::1', 600, 60000);
      const frontend = await fetch(origin + '/');
      expect(frontend.status).toBe(404);
      await frontend.text();
      const api = await fetch(origin + '/api/health');
      expect(api.status).toBe(429);
      expect((await api.json()).message).toBeTruthy();
    } finally {
      await isolated.close();
    }
  });
});

it('mantém a política de segurança compatível com acesso HTTP na rede local', async () => {
  const response = await fetch(base + '/health');
  expect(response.status).toBe(200);
  const policy = response.headers.get('content-security-policy');
  expect(policy).toContain("default-src 'self'");
  expect(policy).not.toContain('upgrade-insecure-requests');
  expect(response.headers.has('strict-transport-security')).toBe(false);
});

afterAll(async () => {
  await app?.close();
  await db.$disconnect();
});
describe('Autenticação e autorização no backend', () => {
  it('reserva a administração mesmo com permissões individuais antigas', async () => {
    const permissions = Object.fromEntries(
      ['users', 'settings', 'branches', 'audit'].map(module => [module + ':view', true]),
    );
    const user = await db.user.create({data:{
      name:'Supervisor de teste', username:id(), email:id()+'@example.invalid',
      branchId:branch.id, role:'SUPERVISOR', permissions, passwordHash:hashed, mustChangePassword:false,
    }});
    const auth = await login(user);
    expect(auth.result.response.status).toBe(200);
    for (const route of ['/settings', '/list/users', '/list/branches', '/list/audit', '/ssa/integrations/apisul']) {
      expect((await http(route, undefined, auth)).response.status).toBe(403);
    }
    expect((await http('/account', undefined, auth)).response.status).toBe(200);
  });
  it('gera login em minúsculas e senha temporária não persistida em texto', async () => {
    const r = await catalog.user(actor, {
      name: 'Colaborador Fictício',
      email: `PESSOA.${id()}@patrus.com.br`,
      branchId: branch.id,
      role: 'OPERATOR',
      active: true,
    });
    expect(r.user.username).toBe(r.user.email.split('@')[0]);
    expect(r.temporaryPassword!.length).toBeGreaterThanOrEqual(16);
    const u = await db.user.findUniqueOrThrow({ where: { id: r.user.id } });
    expect(u.passwordHash).not.toBe(r.temporaryPassword);
    expect(u.passwordHash.startsWith('$argon2id$')).toBe(true);
    await expect(
      catalog.user(actor, {
        name: 'Duplicado',
        email: r.user.email,
        branchId: branch.id,
        role: 'OPERATOR',
      }),
    ).rejects.toThrow();
    await expect(
      catalog.user(actor, {
        name: 'Domínio inválido',
        email: `${id()}@example.org`,
        branchId: branch.id,
        role: 'OPERATOR',
      }),
    ).rejects.toThrow('Domínio');
  });
  it('primeiro acesso só libera módulos após alteração da senha', async () => {
    const r = await catalog.user(actor, {
      name: 'Primeiro Acesso Teste',
      email: `${id()}@patrus.com.br`,
      branchId: branch.id,
      role: 'OPERATOR',
    });
    const auth = await login(r.user, r.temporaryPassword);
    expect(auth.result.response.status).toBe(200);
    expect((await http('/global-search?q=SSA', undefined, auth)).response.status).toBe(403);
    const changed = await http(
      '/password',
      { current: r.temporaryPassword, password: 'Nova!Senha12345' },
      auth,
    );
    expect(changed.response.status).toBe(201);
    expect((await http('/account', undefined, auth)).response.status).toBe(401);
    const next = await login(r.user, 'Nova!Senha12345');
    expect((await http('/global-search?q=SSA', undefined, next)).response.status).toBe(200);
  });
  it('rejeita senha temporária expirada e usuário desativado', async () => {
    const expired = await db.user.create({
      data: {
        name: 'Expirado Teste',
        email: `${id()}@patrus.com.br`,
        username: id(),
        branchId: branch.id,
        role: 'OPERATOR',
        passwordHash: hashed,
        mustChangePassword: true,
        temporaryExpiresAt: new Date(Date.now() - 1000),
      },
    });
    expect((await login(expired)).result.response.status).toBe(401);
    await db.user.update({ where: { id: actor.id }, data: { active: false } });
    expect((await login()).result.response.status).toBe(401);
  });
  it('recusa cadastro de filial sem token CSRF', async () => {
    const auth = await login();
    const withoutCsrf = await http(
      '/catalog/branches',
      { driverId: driver.id },
      { cookie: auth.cookie, csrf: '' },
    );
    expect(withoutCsrf.response.status).toBe(403);
  });
  it('recuperação usa token único e revoga todas as sessões', async () => {
    const { hashToken } = await import('./access');
    const token = id() + id();
    await db.passwordReset.create({
      data: { userId: actor.id, tokenHash: hashToken(token), expiresAt: due() },
    });
    const auth = await login();
    expect(
      (await http('/auth/reset', { token, password: 'Nova!Senha12345' })).response.status,
    ).toBe(200);
    expect((await http('/account', undefined, auth)).response.status).toBe(401);
    expect(
      (await http('/auth/reset', { token, password: 'Outra!Senha12345' })).response.status,
    ).toBe(400);
  });
  it('protege o histórico de auditoria contra alteração no banco', async () => {
    await catalog.resetUser(actor,actor.id);
    const log = await db.auditLog.findFirstOrThrow({ where: { branchId: branch.id } });
    await expect(
      db.auditLog.update({ where: { id: log.id }, data: { action: 'FRAUD' } }),
    ).rejects.toThrow('Immutable history');
  });
});
  it('acesso adicional por filial depende de concessão e mantém o contexto isolado', async () => {
    const created = await catalog.user(actor, {
      name: 'Operador de teste',
      email: 'op' + id() + '@patrus.com.br',
      branchId: branch.id,
      branchIds: [branch.id, other.id],
      role: 'OPERATOR',
    });
    const u = await db.user.update({
        where: { id: created.user.id },
        data: { passwordHash: hashed, mustChangePassword: false },
      }),
      auth = await login(u);
    expect((await http('/account/branches', undefined, auth)).data).toHaveLength(2);
    expect((await http('/account/branch', { branchId: other.id }, auth)).response.status).toBe(201);
    expect((await http('/account', undefined, auth)).data.user.branchId).toBe(other.id);
    expect((await http('/account/branch', { branchId: id() }, auth)).response.status).toBe(400);
    expect((await http('/list/drivers', undefined, auth)).response.status).toBe(404);
    await expect(
      catalog.user(actor, { ...u, branchIds: [branch.id], version: 0 }, u.id),
    ).rejects.toThrow('alterado');
  });
  it('MFA é obrigatório no login, bloqueia repetição e nunca vaza segredo em listas', async () => {
    const auth = await login();
    const setup = await http('/account/mfa/setup', { password: secret }, auth);
    expect(setup.response.status).toBe(201);
    const otp = totp(setup.data.secret, actor.email);
    expect(
      (await http('/account/mfa/confirm', { code: otp.generate() }, auth)).response.status,
    ).toBe(201);
    const noCode = await http('/auth/login', { username: actor.username, password: secret });
    expect(noCode.response.status).toBe(401);
    expect(noCode.data.mfaRequired).toBe(true);
    const replay = await http('/auth/login', {
      username: actor.username,
      password: secret,
      code: otp.generate(),
    });
    expect(replay.response.status).toBe(400);
    const next = await http('/auth/login', {
      username: actor.username,
      password: secret,
      code: otp.generate({ timestamp: Date.now() + 30000 }),
    });
    expect(next.response.status).toBe(200);
    const cookie = next.response.headers.get('set-cookie')!.split(';')[0];
    const list = await http('/list/users', undefined, { cookie, csrf: next.data.csrf });
    const serialized = JSON.stringify(list.data);
    expect(serialized).not.toContain(setup.data.secret);
    expect(serialized).not.toContain('mfaSecret');
    expect(serialized).not.toContain('passwordHash');
    const stored = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
    expect(stored.mfaSecret).not.toContain(setup.data.secret);
  });
