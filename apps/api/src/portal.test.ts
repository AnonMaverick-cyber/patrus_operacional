import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import ExcelJS from 'exceljs';
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set('schema', 'patrus_test');
process.env.DATABASE_URL = url.toString();
process.env.STORAGE_PATH = path.join(process.env.PATRUS_TEST_ROOT!, 'portal-storage');
const { db } = await import('./db');
const { Ledger } = await import('./ledger');
const { Catalog } = await import('./catalog');
const { Queries } = await import('./queries');
const { Imports } = await import('./imports');
const { Compensations } = await import('./compensations');
const { passwordHash, rateLimit } = await import('./auth');
const { createApp } = await import('./main');
const { Operations } = await import('./operations');
const { ReturnWorkflow } = await import('./returns');
const { withEffectiveDate } = await import('./db');
const { totp } = await import('./mfa');
const { syncNotifications } = await import('./notifications');
const { Reports } = await import('./reports');
const ledger = new Ledger(),
  catalog = new Catalog(),
  queries = new Queries(),
  imports = new Imports();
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
const today = () => new Date(fixtureTime);
const due = () => new Date(+fixtureTime + 7 * 86400000);
async function available(branchId = branch.id, location = 'AVAILABLE') {
  return (
    (
      await db.stockBalance.findUnique({
        where: { branchId_palletTypeId_location: { branchId, palletTypeId: type.id, location } },
      })
    )?.quantity || 0
  );
}
async function dispatch(quantity = 100, key = id()) {
  return ledger.dispatch(
    actor,
    {
      driverId: driver.id,
      vehicleId: vehicle.id,
      date: today(),
      dueDate: due(),
      checker: 'Conferente de teste',
      items: [{ palletTypeId: type.id, quantity }],
    },
    key,
  );
}
async function transfer(quantity = 100, kind = 'LOAN', who = actor, destination = other.id) {
  return ledger.transfer(
    who,
    {
      destinationId: destination,
      rps: `TEST-${id()}`,
      rpsDate: today(),
      date: today(),
      dueDate: due(),
      driver: 'Motorista de teste',
      tractor: 'TST1A23',
      trailer: 'TST4B56',
      checker: 'Conferente de teste',
      kind,
      items: [{ palletTypeId: type.id, quantity }],
    },
    id(),
  );
}
async function receive(t: any, received = 100, who = actor) {
  return ledger.receive(
    who,
    t.id,
    {
      source: 'Comprovante de recebimento de teste',
      checker: 'Conferente',
      items: [{ itemId: t.items[0].id, received }],
    },
    id(),
  );
}
async function obligation(doc: any) {
  return db.obligation.findFirstOrThrow({ where: { documentId: doc.id } });
}
async function ret(o: any, good: number, damaged = 0, inTransit = false, key = id()) {
  return ledger.return(
    actor,
    {
      kind: o.kind,
      counterpartyId: o.counterpartyId,
      rps: o.kind === 'BRANCH' ? `RET-${id()}` : undefined,
      date: today(),
      checker: 'Conferente',
      inTransit,
      allocations: [{ obligationId: o.id, good, damaged }],
    },
    key,
  );
}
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
  const initial = await ledger.adjustment(
    actor,
    {
      palletTypeId: type.id,
      quantity: 1000,
      reason: 'Estoque inicial exclusivo de teste',
      kind: 'INITIAL',
    },
    id(),
  );
  await ledger.approveAdjustment(actor, initial.id, true, id());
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
  const profile = { email, name: 'Colaborador novo', registration: '123', department: 'Operação', position: 'Conferente' };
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
describe('Razão de estoque e devoluções', () => {
  it('inventário rejeita contagem omitida e aprovação após nova movimentação', async () => {
    await expect(
      ledger.adjustment(
        actor,
        {
          palletTypeId: type.id,
          quantity: 0,
          kind: 'INVENTORY',
          reason: 'Contagem física de teste sem valor informado',
        },
        id(),
      ),
    ).rejects.toThrow('explicitamente');
    const inventory = await ledger.adjustment(
      actor,
      {
        palletTypeId: type.id,
        quantity: 0,
        counted: 980,
        kind: 'INVENTORY',
        reason: 'Contagem física de teste com divergência',
      },
      id(),
    );
    await dispatch(10);
    await expect(ledger.approveAdjustment(actor, inventory.id, true, id())).rejects.toThrow(
      'estoque mudou',
    );
    expect(await available()).toBe(990);
  });
  it('anexos exigem sessão e filial autorizada; arquivos falsos são rejeitados', async () => {
    const d = await dispatch();
    const auth = await login();
    const png = fs.readFileSync(path.resolve('../web/public/patrus-symbol.png'));
    const form = new FormData();
    form.append('file', new Blob([png], { type: 'image/png' }), 'comprovante-teste.png');
    const uploaded = await fetch(base + `/documents/${d.id}/attachments`, {
      method: 'POST',
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const attachment = await uploaded.json();
    const download = await fetch(base + `/attachments/${attachment.id}`, {
      headers: { cookie: auth.cookie },
    });
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer()).equals(png)).toBe(true);
    expect((await fetch(base + `/attachments/${attachment.id}`)).status).toBe(401);
    const outsider = await db.user.create({
      data: {
        name: 'Consulta em outra filial',
        username: id(),
        email: `${id()}@patrus.com.br`,
        branchId: other.id,
        role: 'VIEWER',
        passwordHash: hashed,
        mustChangePassword: false,
      },
    });
    const otherAuth = await login(outsider);
    expect(
      (
        await fetch(base + `/attachments/${attachment.id}`, {
          headers: { cookie: otherAuth.cookie },
        })
      ).status,
    ).toBe(403);
    const invalid = new FormData();
    invalid.append(
      'file',
      new Blob(['<script>teste</script>'], { type: 'image/png' }),
      'falso.png',
    );
    const rejected = await fetch(base + `/documents/${d.id}/attachments`, {
      method: 'POST',
      headers: { cookie: auth.cookie, 'x-csrf-token': auth.csrf },
      body: invalid,
    });
    expect(rejected.status).toBe(400);
  });
  it('saída 100, retornos 30 e 20, saldo 50 e encerramento integral', async () => {
    const d = await dispatch();
    let o = await obligation(d);
    expect(await available()).toBe(900);
    await ret(o, 30);
    await ret(o, 20);
    o = await obligation(d);
    expect(o.confirmed - o.settled).toBe(50);
    expect(await available()).toBe(950);
    await ret(o, 50);
    expect((await obligation(d)).settled).toBe(100);
    expect((await db.dispatch.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('CLOSED');
    expect(await available()).toBe(1000);
  });
  it('repete a mesma chave sem duplicar a saída', async () => {
    const key = id();
    const d = await dispatch(100, key);
    const again = await dispatch(100, key);
    expect(again.id).toBe(d.id);
    expect(await available()).toBe(900);
    expect(await db.obligation.count({ where: { documentId: d.id } })).toBe(1);
    await expect(dispatch(90, key)).rejects.toThrow('outra operação');
  });
  it('impede saída sem estoque e quantidade inválida', async () => {
    await expect(dispatch(1001)).rejects.toThrow('Estoque insuficiente');
    await expect(dispatch(-5)).rejects.toThrow();
    await expect(dispatch(0)).rejects.toThrow();
    expect(await available()).toBe(1000);
  });
  it('impede devolução superior ao saldo e preserva a transação', async () => {
    const o = await obligation(await dispatch(50));
    await expect(ret(o, 51)).rejects.toThrow('superior');
    expect(await available()).toBe(950);
    expect((await db.obligation.findUniqueOrThrow({ where: { id: o.id } })).settled).toBe(0);
  });
  it('repetição de confirmação não baixa a devolução duas vezes', async () => {
    const o = await obligation(await dispatch());
    const key = id();
    await ret(o, 30, 0, false, key);
    await ret(o, 30, 0, false, key);
    expect((await db.obligation.findUniqueOrThrow({ where: { id: o.id } })).settled).toBe(30);
    expect(await available()).toBe(930);
  });
  it('recebe danificados em quarentena e segue a política de baixa', async () => {
    const o = await obligation(await dispatch());
    await ret(o, 80, 20);
    expect(await available()).toBe(980);
    expect(await available(branch.id, 'QUARANTINE')).toBe(20);
    expect((await db.obligation.findUniqueOrThrow({ where: { id: o.id } })).settled).toBe(100);
  });
  it('mantém obrigação de qualidade e aceita reposição sem duplicar a posse física', async () => {
    await db.setting.update({
      where: { key: 'policy' },
      data: { value: { settleDamaged: false } },
    });
    const o = await obligation(await dispatch(10));
    await ret(o, 0, 10);
    let current = await db.obligation.findUniqueOrThrow({ where: { id: o.id } });
    expect(current.qualityPending).toBe(10);
    expect(current.settled).toBe(0);
    expect(await available(branch.id, 'DRIVER')).toBe(0);
    await ret(current, 10);
    current = await db.obligation.findUniqueOrThrow({ where: { id: o.id } });
    expect(current.qualityPending).toBe(0);
    expect(current.settled).toBe(10);
    expect(await available()).toBe(1000);
  });
  it('duas devoluções simultâneas não consomem o mesmo saldo', async () => {
    const o = await obligation(await dispatch());
    const result = await Promise.allSettled([ret(o, 70), ret(o, 70)]);
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(result.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await db.obligation.findUniqueOrThrow({ where: { id: o.id } })).settled).toBe(70);
    expect(await available()).toBe(970);
  });
  it('duas saídas simultâneas não geram estoque negativo', async () => {
    const r = await Promise.allSettled([dispatch(600), dispatch(600)]);
    expect(r.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
    expect(await available()).toBe(400);
  });
  it('estorna por lançamentos inversos, preservando o documento original', async () => {
    const d = await dispatch();
    const o = await obligation(d);
    const r = await ret(o, 30);
    await expect(
      ledger.reverse(actor, d.id, 'Estorno autorizado para teste', id()),
    ).rejects.toThrow('primeiro');
    await ledger.reverse(actor, r.id, 'Estorno autorizado para teste', id());
    expect(await available()).toBe(900);
    await ledger.reverse(actor, d.id, 'Estorno autorizado para teste', id());
    expect(await available()).toBe(1000);
    expect((await db.dispatch.findUniqueOrThrow({ where: { id: d.id } })).status).toBe('REVERSED');
    expect(
      await db.stockMovement.count({ where: { operationId: d.id, kind: 'REVERSAL' } }),
    ).toBeGreaterThan(0);
  });
  it('não permite motorista inativo nem um veículo de outra filial', async () => {
    await db.driver.update({ where: { id: driver.id }, data: { active: false } });
    await expect(dispatch()).rejects.toThrow('ativos');
    await db.driver.update({ where: { id: driver.id }, data: { active: true } });
    await db.vehicle.update({ where: { id: vehicle.id }, data: { branchId: other.id } });
    await expect(
      ledger.dispatch(
        { ...actor, role: 'OPERATOR' },
        {
          driverId: driver.id,
          vehicleId: vehicle.id,
          date: today(),
          dueDate: due(),
          checker: 'Teste',
          items: [{ palletTypeId: type.id, quantity: 1 }],
        },
        id(),
      ),
    ).rejects.toThrow('outra filial');
  });
});
describe('Transferências, recebimento e divergências', () => {
  it('expede 100, confirma 95 e mantém os 5 divergentes rastreáveis', async () => {
    const t = await transfer();
    expect((await obligation(t)).awaiting).toBe(100);
    expect(await available(branch.id, 'TRANSIT')).toBe(100);
    await receive(t, 95);
    const o = await obligation(t);
    expect(o.confirmed).toBe(95);
    expect(o.awaiting).toBe(5);
    expect(await available(branch.id, 'INVESTIGATION')).toBe(5);
    expect(await db.discrepancy.count({ where: { transferId: t.id, status: 'OPEN' } })).toBe(1);
    const d = await db.discrepancy.findFirstOrThrow({ where: { transferId: t.id } });
    await ledger.resolve(
      actor,
      d.id,
      { resolution: 'CONFIRMED', note: 'Comprovante posterior confirmado na filial destinatária' },
      id(),
    );
    expect((await obligation(t)).confirmed).toBe(100);
    expect((await obligation(t)).awaiting).toBe(0);
    expect(await available(branch.id, 'INVESTIGATION')).toBe(0);
  });
  it('retorno em trânsito reserva saldo sem abater a dívida ou aumentar o estoque', async () => {
    const t = await transfer();
    await receive(t);
    const o = await obligation(t);
    const r = await ret(o, 40, 0, true);
    expect((await obligation(t)).settled).toBe(0);
    expect(await available()).toBe(900);
    await expect(ret(o, 70)).rejects.toThrow('superior');
    await ledger.confirmReturn(
      actor,
      r.id,
      { source: 'Recebimento físico conferido em SSA' },
      id(),
    );
    expect((await obligation(t)).settled).toBe(40);
    expect(await available()).toBe(940);
    await expect(
      ledger.confirmReturn(actor, r.id, { source: 'Recebimento físico conferido em SSA' }, id()),
    ).rejects.toThrow('já conferida');
  });
  it('um retorno pode baixar várias RPS sem duplicar a quantidade', async () => {
    const t1 = await transfer(60),
      t2 = await transfer(40);
    await receive(t1, 60);
    await receive(t2, 40);
    const o1 = await obligation(t1),
      o2 = await obligation(t2);
    await ledger.return(
      actor,
      {
        kind: 'BRANCH',
        counterpartyId: other.id,
        rps: `RET-${id()}`,
        date: today(),
        checker: 'Teste',
        allocations: [
          { obligationId: o1.id, good: 60, damaged: 0 },
          { obligationId: o2.id, good: 20, damaged: 0 },
        ],
      },
      id(),
    );
    expect((await obligation(t1)).settled).toBe(60);
    expect((await obligation(t2)).settled).toBe(20);
    expect(await available()).toBe(980);
  });
  it('transferência definitiva não gera obrigação', async () => {
    const t = await transfer(50, 'DEFINITIVE');
    await receive(t, 50);
    expect(await db.obligation.count({ where: { documentId: t.id } })).toBe(0);
    expect(await available()).toBe(950);
    expect(await available(other.id)).toBe(50);
    expect(await available(branch.id, 'TRANSFERRED')).toBe(50);
  });
  it('consulta saldo histórico pelo razão sem usar o saldo atual', async () => {
    const t = await transfer();
    await receive(t);
    const cutoff = new Date();
    await new Promise((r) => setTimeout(r, 10));
    await ret(await obligation(t), 40);
    const historical = (await queries.branchBalances(actor, cutoff.toISOString())).find(
      (b) => b.id === other.id,
    )!;
    const current = (await queries.branchBalances(actor)).find((b) => b.id === other.id)!;
    expect(historical.receivable).toBe(100);
    expect(current.receivable).toBe(60);
  });
  it('compensa formalmente saldos brutos sem movimentação física', async () => {
    const t = await transfer();
    await receive(t);
    const otherActor = { ...actor, branchId: other.id };
    const inbound = await transfer(40, 'LOAN', otherActor, branch.id);
    await receive(inbound, 40, otherActor);
    const c = await new Compensations().request(
      actor,
      {
        counterpartyId: other.id,
        palletTypeId: type.id,
        quantity: 30,
        note: 'Compensação formal aprovada para teste de integridade',
      },
      id(),
    );
    const count = await db.stockMovement.count();
    await new Compensations().approve(actor, c.id, true, id());
    expect(await db.stockMovement.count()).toBe(count);
    const balances = (await queries.branchBalances(actor)).find((b) => b.id === other.id)!;
    expect(balances.receivable).toBe(70);
    expect(balances.payable).toBe(10);
  });
});
describe('Autenticação e autorização no backend', () => {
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
    expect((await http('/dashboard', undefined, auth)).response.status).toBe(403);
    const changed = await http(
      '/password',
      { current: r.temporaryPassword, password: 'Nova!Senha12345' },
      auth,
    );
    expect(changed.response.status).toBe(201);
    expect((await http('/account', undefined, auth)).response.status).toBe(401);
    const next = await login(r.user, 'Nova!Senha12345');
    expect((await http('/dashboard', undefined, next)).response.status).toBe(200);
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
  it('impede criação por visualizador, CSRF e IDOR entre filiais', async () => {
    const viewer = { ...actor, role: 'VIEWER' };
    await expect(dispatch()).resolves.toBeDefined();
    await expect(
      ledger.adjustment(
        viewer,
        {
          palletTypeId: type.id,
          quantity: 10,
          kind: 'ADJUSTMENT',
          reason: 'Tentativa sem permissão',
        },
        id(),
      ),
    ).rejects.toThrow('permissão');
    const auth = await login();
    const withoutCsrf = await http(
      '/dispatches',
      { driverId: driver.id },
      { cookie: auth.cookie, csrf: '' },
    );
    expect(withoutCsrf.response.status).toBe(403);
    const outsider = { ...actor, role: 'OPERATOR', branchId: other.id };
    const doc = await db.dispatch.findFirstOrThrow({ where: { branchId: branch.id } });
    await expect(
      ledger.reverse(outsider, doc.id, 'Tentativa de outra filial', id()),
    ).rejects.toThrow();
    expect((await queries.list(outsider, 'dispatches', {})).rows).toHaveLength(0);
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
    const log = await db.auditLog.findFirstOrThrow({ where: { branchId: branch.id } });
    await expect(
      db.auditLog.update({ where: { id: log.id }, data: { action: 'FRAUD' } }),
    ).rejects.toThrow('Immutable history');
  });
});
describe('Importação segura e equipamentos', () => {
  async function file(rows: any[][]) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('ABA INFORMADA');
    for (const row of rows) ws.addRow(row);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, originalname: 'teste.xlsx', size: buffer.length } as Express.Multer.File;
  }
  it('descobre abas sem presumir layout, mapeia e importa com segurança', async () => {
    const f = await file([
      ['Nome no Excel', 'Identificação'],
      ['  Pessoa   Teste  ', '123'],
      ['Outra Pessoa', '456'],
    ]);
    expect((await imports.sheets(actor, f)).sheets[0].name).toBe('ABA INFORMADA');
    const preview = await imports.preview(actor, f, {
      sheet: 'ABA INFORMADA',
      target: 'drivers',
      mapping: JSON.stringify({ name: 0, registration: 1 }),
    });
    expect(preview.valid).toBe(2);
    const r = await imports.commit(actor, preview.id, false, id());
    expect(r.imported).toBe(2);
    await expect(imports.commit(actor, preview.id, false, id())).rejects.toThrow('já processada');
    await expect(
      imports.preview(actor, f, {
        sheet: 'ABA INFORMADA',
        target: 'drivers',
        mapping: JSON.stringify({ name: 0 }),
      }),
    ).rejects.toThrow('já foram importados');
  });
  it('identifica duplicidades, datas inválidas e quantidades negativas', async () => {
    const f = await file([
      ['motorista', 'placa', 'tipo', 'saldo', 'prazo'],
      [driver.name, vehicle.plate, type.code, 10, '31/99/2026'],
      [driver.name, vehicle.plate, type.code, -2, '30/11/2026'],
      [driver.name, vehicle.plate, type.code, -2, '30/11/2026'],
    ]);
    const p = await imports.preview(actor, f, {
      sheet: 'ABA INFORMADA',
      target: 'driver-balances',
      mapping: JSON.stringify({ driver: 0, plate: 1, palletCode: 2, quantity: 3, dueDate: 4 }),
      cutoff: new Date(Date.now() - 1000).toISOString(),
    });
    expect(p.errors.length).toBeGreaterThanOrEqual(4);
    expect(p.valid).toBe(0);
    await expect(imports.commit(actor, p.id, false, id())).rejects.toThrow('Corrija');
  });
  it('rejeita arquivo criptografado e não sobrescreve estoque existente', async () => {
    const encrypted = {
      buffer: Buffer.from('d0cf11e0a1b11ae1', 'hex'),
      originalname: 'protegida.xlsx',
    } as Express.Multer.File;
    await expect(imports.sheets(actor, encrypted)).rejects.toThrow('criptografada');
    const f = await file([
      ['tipo', 'quantidade'],
      [type.code, 99],
    ]);
    const p = await imports.preview(actor, f, {
      sheet: 'ABA INFORMADA',
      target: 'stock',
      mapping: JSON.stringify({ palletCode: 0, quantity: 1 }),
      cutoff: new Date(Date.now() - 1000).toISOString(),
    });
    await expect(imports.commit(actor, p.id, false, id())).rejects.toThrow('já movimentado');
    expect(await available()).toBe(1000);
  });
  it('paleteira tem cadastro individual, retirada e devolução com checklist', async () => {
    const jack = await catalog.save(actor, 'jacks', {
      code: `J-${id()}`,
      location: 'Setor de teste',
    });
    const checklist = { wheels: true, forks: true, hydraulics: true, clean: true };
    await catalog.jackMovement(
      actor,
      jack.id,
      { kind: 'WITHDRAW', responsible: 'Pessoa teste', location: 'Expedição', checklist },
      id(),
    );
    expect((await db.palletJack.findUniqueOrThrow({ where: { id: jack.id } })).status).toBe(
      'IN_USE',
    );
    await expect(
      catalog.jackMovement(
        actor,
        jack.id,
        {
          kind: 'RETURN',
          responsible: 'Pessoa teste',
          location: 'Expedição',
          checklist: { ...checklist, wheels: false },
        },
        id(),
      ),
    ).rejects.toThrow('Checklist');
    await catalog.jackMovement(
      actor,
      jack.id,
      { kind: 'RETURN', responsible: 'Pessoa teste', location: 'Expedição', checklist },
      id(),
    );
    expect((await db.palletJack.findUniqueOrThrow({ where: { id: jack.id } })).status).toBe(
      'AVAILABLE',
    );
  });
});

describe('Complementos operacionais e segurança', () => {
  const ops = new Operations(),
    returns = new ReturnWorkflow();
  it('consulta de obrigações não contorna permissão negada para transferências', async () => {
    const t = await transfer(10);
    await receive(t, 10);
    await dispatch(10);
    const limited = { ...actor, role: 'OPERATOR', permissions: { 'transfers:view': false } };
    const rows = await queries.obligations(limited);
    expect(rows.every((o) => o.kind === 'DRIVER')).toBe(true);
    await expect(
      queries.obligations(limited, { kind: 'DRIVER', direction: 'OUTBOUND' }),
    ).rejects.toThrow('permissão');
  });
  it('lançamento retroativo sem base física histórica é rejeitado por inteiro', async () => {
    await expect(
      withEffectiveDate(new Date(Date.now() - 86400000), () => dispatch(10)),
    ).rejects.toThrow('histórico');
    expect(await available()).toBe(1000);
    expect(await db.dispatch.count({ where: { branchId: branch.id } })).toBe(0);
  });
  it('registra envio de unidade sem operador e devolução de SSA sem baixa antecipada', async () => {
    const t = await ledger.transfer(
      actor,
      {
        originId: other.id,
        destinationId: branch.id,
        rps: 'IN-' + id(),
        rpsDate: today(),
        date: today(),
        dueDate: due(),
        driver: 'Motorista de teste',
        tractor: 'TST1A23',
        trailer: 'TST4B56',
        checker: actor.name,
        confirmationSource: 'RPS corporativa conferida em SSA',
        items: [{ palletTypeId: type.id, quantity: 100 }],
      },
      id(),
    );
    expect(t.externalOrigin).toBe(true);
    expect(await available()).toBe(1000);
    await receive(t, 100);
    expect(await available()).toBe(1100);
    const o = await obligation(t);
    expect(o.branchId).toBe(other.id);
    const input = {
      kind: 'BRANCH',
      direction: 'OUTBOUND',
      counterpartyId: other.id,
      rps: 'OUT-' + id(),
      date: today(),
      checker: actor.name,
      planned: true,
      allocations: [{ obligationId: o.id, good: 40, damaged: 0 }],
    };
    const r = await ledger.return(actor, input, id());
    expect(await available()).toBe(1100);
    expect((await obligation(t)).settled).toBe(0);
    await returns.dispatch(actor, r.id, id());
    expect(await available()).toBe(1060);
    expect(await available(branch.id, 'RETURN_TRANSIT')).toBe(40);
    expect((await queries.branchBalances(actor)).find((b) => b.id === other.id)?.payable).toBe(100);
    await ledger.confirmReturn(
      actor,
      r.id,
      { source: 'Comprovante de entrega na filial credora' },
      id(),
    );
    expect((await obligation(t)).settled).toBe(40);
    expect(await available(branch.id, 'RETURN_TRANSIT')).toBe(0);
    expect((await queries.branchBalances(actor)).find((b) => b.id === other.id)?.payable).toBe(60);
    await expect(ledger.confirmReturn(actor, r.id, { source: 'Repetido' }, id())).rejects.toThrow();
  });
  it('FIFO é conferido no backend e alocações manuais exigem aprovação', async () => {
    const first = await dispatch(50),
      second = await dispatch(30),
      a = await obligation(first),
      b = await obligation(second);
    const operator = { ...actor, role: 'OPERATOR' };
    const payload = {
      kind: 'DRIVER',
      counterpartyId: driver.id,
      date: today(),
      checker: actor.name,
      allocations: [{ obligationId: b.id, good: 20, damaged: 0 }],
    };
    await expect(ledger.return(operator, payload, id())).rejects.toThrow('FIFO');
    await expect(ledger.return(operator, { ...payload, manual: true }, id())).rejects.toThrow(
      'permissão',
    );
    const planned = await ledger.return(
      actor,
      { ...payload, allocations: [{ obligationId: a.id, good: 50, damaged: 0 }], planned: true },
      id(),
    );
    await expect(
      ledger.reverse(actor, first.id, 'Tentativa com reserva de retorno', id()),
    ).rejects.toThrow();
    await returns.cancel(actor, planned.id, 'Previsão cancelada com justificativa', id());
    expect(
      (await queries.obligations(actor, { kind: 'DRIVER' })).find((o) => o.id === a.id)?.free,
    ).toBe(50);
    await ledger.return(actor, { ...payload, manual: true }, id());
    expect((await obligation(second)).settled).toBe(20);
  });
  it('cancelamento de retorno expedido devolve o estoque sem alterar a dívida', async () => {
    const t = await transfer();
    await receive(t);
    const o = await obligation(t),
      otherActor = { ...actor, branchId: other.id };
    const r = await ledger.return(
      otherActor,
      {
        kind: 'BRANCH',
        direction: 'OUTBOUND',
        counterpartyId: branch.id,
        rps: 'RET-' + id(),
        date: today(),
        checker: actor.name,
        inTransit: true,
        allocations: [{ obligationId: o.id, good: 25, damaged: 0 }],
      },
      id(),
    );
    expect(await available(other.id)).toBe(75);
    await returns.cancel(otherActor, r.id, 'Viagem cancelada antes de receber', id());
    expect(await available(other.id)).toBe(100);
    expect((await obligation(t)).settled).toBe(0);
  });
  it('aquisição e descarte usam aprovações, idempotência e razão', async () => {
    const request = await ops.stockRequest(
      actor,
      {
        kind: 'PURCHASE',
        palletTypeId: type.id,
        quantity: 20,
        reason: 'Aquisição conferida com documento',
      },
      id(),
    );
    expect(await available()).toBe(1000);
    const key = id();
    await Promise.all([
      ops.stockApprove(actor, request.id, true, key),
      ops.stockApprove(actor, request.id, true, key),
    ]);
    expect(await available()).toBe(1020);
    const reserve = await ops.stockRequest(
      actor,
      {
        kind: 'RESERVE',
        palletTypeId: type.id,
        quantity: 30,
        reason: 'Reserva para expedição autorizada',
      },
      id(),
    );
    await ops.stockApprove(actor, reserve.id, true, id());
    expect(await available()).toBe(990);
    expect(await available(branch.id, 'RESERVED')).toBe(30);
    await expect(ops.stockApprove(actor, reserve.id, true, id())).rejects.toThrow('tratada');
  });
  it('baixa administrativa não inventa devolução física e respeita reservas', async () => {
    const d = await dispatch(),
      o = await obligation(d),
      request = await ops.liabilityRequest(
        actor,
        { obligationId: o.id, quantity: 20, reason: 'Ajuste autorizado com evidências' },
        id(),
      );
    await ops.liabilityApprove(actor, request.id, true, id());
    expect(await available()).toBe(900);
    expect((await obligation(d)).settled).toBe(20);
    expect(
      await db.obligationMovement.count({
        where: { obligationId: o.id, kind: 'AUTHORIZED_ADJUSTMENT' },
      }),
    ).toBe(1);
  });
  it('metadados rejeitam versão antiga e cancelamento não pode ser estornado novamente', async () => {
    const d = await dispatch(10),
      input = {
        version: d.version,
        dueDate: due(),
        checker: actor.name,
        notes: 'Conferido',
        reason: 'Prorrogação operacional autorizada',
      };
    await ops.edit(actor, 'dispatches', d.id, input, id());
    await expect(ops.edit(actor, 'dispatches', d.id, input, id())).rejects.toThrow('alterado');
    await ops.cancel(actor, 'dispatches', d.id, 'Cancelamento autorizado antes do retorno', id());
    expect(await available()).toBe(1000);
    await expect(
      ledger.reverse(actor, d.id, 'Segunda tentativa de estorno bloqueada', id()),
    ).rejects.toThrow();
    expect(await available()).toBe(1000);
  });
  it('manutenção exige checklist, detecta conflitos e agenda recorrência', async () => {
    const jack = await catalog.save(actor, 'jacks', {
        code: 'MAN-' + id(),
        asset: 'ATIVO-' + id(),
        location: 'Setor de teste',
      }),
      m = await ops.maintenance(
        actor,
        { jackId: jack.id, dueDate: today(), responsible: actor.name, intervalDays: 30 },
        id(),
      );
    for (const q of [jack.code.toLowerCase(), jack.asset]) {
      const matching = await queries.list(actor, 'maintenance', { q });
      expect(matching.rows.map((row: any) => row.id)).toEqual([m.id]);
      const outside = await queries.list({ ...actor, branchId: other.id }, 'maintenance', { q });
      expect(outside.total).toBe(0);
    }
    const checklist = { wheels: true, forks: true, hydraulics: true, clean: true };
    await expect(
      ops.maintenanceUpdate(
        actor,
        m.id,
        {
          version: m.version,
          status: 'COMPLETED',
          resolution: 'Checklist incompleto',
          checklist: { ...checklist, wheels: false },
        },
        id(),
      ),
    ).rejects.toThrow('checklist');
    const started = await ops.maintenanceUpdate(
      actor,
      m.id,
      {
        version: m.version,
        status: 'IN_PROGRESS',
        resolution: 'Equipamento em manutenção',
        checklist,
      },
      id(),
    );
    await expect(
      ops.maintenanceUpdate(
        actor,
        m.id,
        {
          version: m.version,
          status: 'WAITING_PARTS',
          resolution: 'Versão antiga de manutenção',
          checklist,
        },
        id(),
      ),
    ).rejects.toThrow('alterada');
    await ops.maintenanceUpdate(
      actor,
      m.id,
      {
        version: started.version,
        status: 'COMPLETED',
        resolution: 'Serviço concluído e conferido',
        checklist,
      },
      id(),
    );
    expect(await db.maintenance.count({ where: { jackId: jack.id, status: 'SCHEDULED' } })).toBe(1);
    expect((await db.palletJack.findUniqueOrThrow({ where: { id: jack.id } })).status).toBe(
      'AVAILABLE',
    );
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
    expect((await http('/list/drivers', undefined, auth)).data.rows).toHaveLength(0);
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
  it('notificações respeitam preferências e não duplicam a sincronização', async () => {
    await db.user.update({
      where: { id: actor.id },
      data: { preferences: { notifications: { enabled: false } } },
    });
    const t = await transfer();
    await syncNotifications(actor);
    expect(await db.notification.count({ where: { userId: actor.id } })).toBe(0);
    await db.user.update({
      where: { id: actor.id },
      data: {
        preferences: { notifications: { enabled: true, kinds: ['transfer'], intervalMinutes: 5 } },
      },
    });
    await syncNotifications(actor);
    const count = await db.notification.count({ where: { userId: actor.id } });
    await syncNotifications(actor);
    expect(await db.notification.count({ where: { userId: actor.id } })).toBe(count);
    expect(count).toBeGreaterThan(0);
    await receive(t);
  });
  it('relatório XLSX mantém quantidades numéricas e respeita filtros de documento', async () => {
    await dispatch(37);
    const exported = await new Reports().export(actor, {
      report: 'dispatches',
      format: 'xlsx',
      driverId: driver.id,
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exported.buffer as any);
    const ws = wb.worksheets[0],
      headers = ws.getRow(5).values as any[];
    const column = headers.indexOf('entregues');
    expect(ws.getCell(6, column).value).toBe(37);
    expect(ws.getCell(7, column).value).toBe(37);
    const hidden = await new Reports().export(actor, {
      report: 'dispatches',
      format: 'csv',
      driverId: id(),
    });
    expect(hidden.buffer.toString('utf8')).not.toContain(driver.name);
  });
  it('histórico mapeado preserva datas, saldos e deduplicação entre arquivos', async () => {
    const start = new Date(Date.now() - 10 * 86400000),
      outDate = new Date(+start + 86400000),
      returnDate = new Date(+outDate + 86400000);
    await withEffectiveDate(start, async () => {
      const a = await ledger.adjustment(
        actor,
        {
          palletTypeId: type.id,
          quantity: 200,
          reason: 'Base histórica física conferida',
          kind: 'ADJUSTMENT',
        },
        id(),
      );
      await ledger.approveAdjustment(actor, a.id, true, id());
    });
    const header = [
      'operation',
      'document',
      'returnDocument',
      'driver',
      'plate',
      'palletCode',
      'quantity',
      'good',
      'damaged',
      'date',
      'dueDate',
    ];
    const doc = 'LEG-' + id();
    const rows = [
      header,
      [
        'SAIDA',
        doc,
        '',
        driver.name,
        vehicle.plate,
        type.code,
        100,
        '',
        '',
        outDate.toISOString(),
        due().toISOString(),
      ],
      [
        'RETORNO',
        doc,
        'LEGRET-' + id(),
        driver.name,
        '',
        type.code,
        '',
        30,
        0,
        returnDate.toISOString(),
        '',
      ],
    ];
    const make = async (data: any[][]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Escolhida pelo usuário');
      data.forEach((r) => ws.addRow(r));
      const buffer = Buffer.from(await wb.xlsx.writeBuffer());
      return { buffer, originalname: 'historico.xlsx', size: buffer.length } as Express.Multer.File;
    };
    const options = {
      sheet: 'Escolhida pelo usuário',
      target: 'history',
      cutoff: today().toISOString(),
      mapping: JSON.stringify(Object.fromEntries(header.map((f, i) => [f, i]))),
    };
    const preview = await imports.preview(actor, await make(rows), options);
    expect(preview.errors).toEqual([]);
    await imports.commit(actor, preview.id, false, id());
    expect(await available()).toBe(1130);
    const d = await db.dispatch.findFirstOrThrow({ where: { branchId: branch.id, document: doc } });
    expect(+d.date).toBe(+outDate);
    const historic = await queries.dashboard(actor, {
      from: start.toISOString(),
      to: new Date(+returnDate + 1000).toISOString(),
      palletTypeId: type.id,
    });
    expect(historic.indicators.available).toBe(130);
    expect(historic.indicators.withDrivers).toBe(70);
    expect(historic.indicators.overdue).toBe(0);
    const duplicate = await imports.preview(actor, await make([header, rows[1]]), options);
    expect(duplicate.valid).toBe(0);
    expect(duplicate.errors.some((e: any) => e.message.includes('já importado'))).toBe(true);
    const opening = await make([
      ['branchCode', 'palletCode', 'quantity', 'dueDate'],
      [other.code, type.code, 1, due().toISOString()],
    ]);
    const p = await imports.preview(actor, opening, {
      sheet: 'Escolhida pelo usuário',
      target: 'branch-balances',
      cutoff: today().toISOString(),
      mapping: JSON.stringify({ branchCode: 0, palletCode: 1, quantity: 2, dueDate: 3 }),
    });
    await expect(imports.commit(actor, p.id, false, id())).rejects.toThrow();
  });
});
