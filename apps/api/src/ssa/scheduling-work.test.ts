import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Actor } from '../access';

// The repository test runner verifies the temporary PostgreSQL instance before loading this suite.
const url = new URL(process.env.DATABASE_URL!);
if (process.env.PATRUS_TEST_DATABASE_URL !== url.toString()) throw Error('Banco isolado de teste obrigatório.');
url.searchParams.set('schema', 'scheduling_work_' + randomUUID().replaceAll('-', ''));
process.env.DATABASE_URL = url.toString();
const { db } = await import('../db');
const { readSchedulingWork: read, changeSchedulingWork: change } = await import('./scheduling-work');
let operator: Actor, peer: Actor, supervisor: Actor, foreign: Actor, viewer: Actor;

async function document(branchId = operator.branchId) {
  const [row] = await db.$queryRaw<{id:string}[]>`
    INSERT INTO logistics_documents(branch_id, composite_key, data, reference_at)
    VALUES (${branchId}::uuid, ${randomUUID()}, '{"G":"CT-e","E":"001"}'::jsonb, now()) RETURNING id`;
  return row.id;
}

beforeAll(async () => {
  execFileSync(process.execPath, [path.resolve('../../node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {stdio:'pipe'});
  const branch = await db.branch.create({data:{code:'SSA', name:'Salvador', city:'Salvador'}});
  const other = await db.branch.create({data:{code:'FEC', name:'Feira', city:'Feira'}});
  async function user(name: string, role: string, branchId = branch.id) {
    return db.user.create({data:{name, username:name, email:name+'@example.invalid', passwordHash:'unused', role, branchId}});
  }
  [operator, peer, supervisor, foreign, viewer] = await Promise.all([
    user('operador', 'OPERATOR'), user('colega', 'SCHEDULER'), user('supervisor', 'SUPERVISOR'),
    user('externo', 'OPERATOR', other.id), user('leitor', 'VIEWER'),
  ]);
}, 60000);
afterAll(() => db.$disconnect());

it('serializa a primeira atribuição e rejeita edições com versão antiga', async () => {
  const id = await document();
  const results = await Promise.allSettled([operator, peer].map(actor => change(actor, id, {action:'claim', version:0})));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected')).toMatchObject({reason:{status:409}});
  const first = await read(operator, id);
  expect(first.history).toHaveLength(1);
  const owner = first.ownerId === operator.id ? operator : peer;
  const other = owner.id === operator.id ? peer : operator;
  await expect(change(other, id, {action:'release', version:1})).rejects.toMatchObject({status:403});
  await expect(change(other, id, {action:'status', status:'Sobra', version:1})).rejects.toMatchObject({status:403});
  const updates = await Promise.allSettled(['Pendente','Sobra'].map(status => change(owner, id, {action:'status', version:1, status})));
  expect(updates.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(updates.find(r => r.status === 'rejected')).toMatchObject({reason:{status:409}});
  expect((await read(owner, id)).history.map(row => row.version)).toEqual([2,1]);
});

it('transfere com autorização, motivo e notificação única na filial', async () => {
  const id = await document();
  await change(operator, id, {action:'claim', version:0});
  const transfer = {action:'transfer', targetId:peer.id, version:1, note:'Cobrir o turno da tarde'};
  await expect(change(operator, id, transfer)).rejects.toMatchObject({status:403});
  await expect(change(supervisor, id, {...transfer, targetId:foreign.id})).rejects.toMatchObject({status:400});
  await expect(change(supervisor, id, {...transfer, targetId:viewer.id})).rejects.toMatchObject({status:400});
  await expect(change(supervisor, id, {...transfer, note:' '})).rejects.toMatchObject({status:400});
  await change(supervisor, id, transfer);
  await expect(change(supervisor, id, transfer)).rejects.toMatchObject({status:409});
  expect((await read(peer, id)).history[0]).toMatchObject({actorName:supervisor.name,
    previous:{ownerId:operator.id}, current:{ownerId:peer.id}, note:transfer.note});
  const notices = await db.notification.findMany({where:{userId:peer.id, key:'scheduling-work:'+peer.branchId+':'+id+':2'}});
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({branchId:peer.branchId, link:'/operacional/agendamentos/documentos'});
});

it('mantém observações e histórico ao limpar o status e impede assumir uma resolvida', async () => {
  const id = await document();
  await change(operator, id, {action:'claim', version:0});
  await change(operator, id, {action:'status', status:'Não localizado', reason:'Volume não localizado', version:1});
  await change(operator, id, {action:'comment', note:'Verificar com a conferência.', version:2});
  await change(operator, id, {action:'clear', version:3});
  const state = await read(operator, id);
  expect(state).toMatchObject({ownerId:operator.id, status:null, reason:null, version:4});
  expect(state.history[0].previous).toMatchObject({status:'Não localizado', reason:'Volume não localizado'});
  expect(state.history[1].note).toBe('Verificar com a conferência.');
  await change(operator, id, {action:'status', status:'Resolvido', version:4});
  await change(operator, id, {action:'release', version:5});
  expect((await read(peer, id)).actions.claim).toBe(false);
  await expect(change(peer, id, {action:'claim', version:6})).rejects.toMatchObject({status:409});
  await change(supervisor, id, {action:'clear', version:6});
  expect((await read(peer, id)).actions.claim).toBe(true);
});

it('restringe mutações e consultas pela filial, permissão e estado do documento', async () => {
  const id = await document();
  await expect(read(foreign, id)).rejects.toMatchObject({status:404});
  await expect(change(foreign, id, {action:'claim', version:0})).rejects.toMatchObject({status:404});
  await expect(change(viewer, id, {action:'comment', note:'Oi', version:0})).rejects.toMatchObject({status:403});
  await db.$executeRaw`UPDATE logistics_documents SET missing=true WHERE id=${id}::uuid`;
  expect((await read(operator, id)).actions.claim).toBe(false);
  await expect(change(operator, id, {action:'claim', version:0})).rejects.toMatchObject({status:403});
});

it('pagina o histórico por versão sem duplicá-lo após nova observação', async () => {
  const id = await document();
  for (let version=0; version<26; version++)
    await change(operator, id, {action:'comment', note:'Conferência '+version, version});
  const first = await read(operator, id);
  expect(first.history).toHaveLength(25);
  await change(operator, id, {action:'comment', note:'Atualização', version:26});
  const older = await read(operator, id, String(first.nextBefore));
  expect(older.history.map(e => e.version)).toEqual([1]);
  expect(older.nextBefore).toBeNull();
});
