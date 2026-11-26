import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import dotenv from 'dotenv';

const root = path.resolve('../..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const url = new URL(process.env.DATABASE_URL!);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  throw new Error('Os testes de paletes exigem PostgreSQL local.');
const schema = 'pallet_trip_test_' + randomUUID().replaceAll('-', '');
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
const { db } = await import('./db');
const { Ledger }=await import('./ledger');
const { createPalletTrip, returnPallets, listPalletTrips, palletTripDashboard, palletTripDetail } =
  await import('./pallet-trips');
let operator: any, other: any, third: any, driver: any, palletType: any, vehicle: any;
const account = async (code: string) => {
  const branch = await db.branch.create({ data: { code, city: code, name: code } });
  return db.user.create({
    data: {
      name: 'Operador ' + code,
      username: code,
      email: code + '@example.invalid',
      passwordHash: 'unused',
      branchId: branch.id,
      role: 'OPERATOR',
      mustChangePassword: false,
    },
  });
};
beforeAll(async () => {
  execFileSync(
    process.execPath,
    [path.join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    { env: process.env, cwd: path.join(root, 'apps/api'), stdio: 'pipe' },
  );
  operator = await account('SSA');
  other = await account('FEC');
  third = await account('VDC');
  driver = await db.driver.create({
    data: { branchId: operator.branchId, name: 'Motorista de teste' },
  });
  vehicle = await db.vehicle.create({ data: { branchId: operator.branchId, plate: 'TST0Z21' } });
  palletType = await db.palletType.create({ data: { code: 'TESTE', name: 'Palete para teste' } });
}, 60000);
afterAll(async () => {
  if (/^pallet_trip_test_[0-9a-f]{32}$/.test(schema))
    await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
  await db.$disconnect();
});
const mixed = (trip: string, quantity: number) => ({
  kind: 'MIXED',
  trip,
  driverId: driver.id,
  quantity,
});
const reconcile = (id: string, quantity: number, key = randomUUID()) =>
  returnPallets(operator, id, { quantity, note: 'Conferência da viagem' }, key);
it('vincula cada devolução à viagem certa e fecha 30 paletes em três prestações', async () => {
  const original = mixed('00030-A', 30),
    key = randomUUID();
  const trip = await createPalletTrip(operator, original, key);
  expect((await createPalletTrip(operator, original, key)).id).toBe(trip.id);
  const second = await createPalletTrip(operator, mixed('00030-B', 7), randomUUID());
  const detail = () => palletTripDetail(operator, trip.id);
  expect((await detail()).trip).toMatchObject({
    trip: '00030-A',
    quantity: 30,
    pending: 30,
    returned: 0,
    status: 'WAITING',
  });
  const receipt = randomUUID();
  await reconcile(trip.id, 20, receipt);
  await reconcile(trip.id, 20, receipt);
  expect((await detail()).trip).toMatchObject({ pending: 10, returned: 20, status: 'PARTIAL' });
  await reconcile(trip.id, 6);
  expect((await detail()).trip).toMatchObject({ pending: 4, returned: 26, status: 'PARTIAL' });
  await expect(reconcile(trip.id, 5)).rejects.toThrow();
  await reconcile(trip.id, 4);
  const complete = await detail();
  expect(complete.trip).toMatchObject({ pending: 0, returned: 30, status: 'SETTLED' });
  expect(
    complete.returns.map((r: any) => r.quantity).sort((a: number, b: number) => a - b),
  ).toEqual([4, 6, 20]);
  expect(
    complete.returns.every(
      (r: any) => r.userName === operator.name && Number.isFinite(+new Date(r.date)),
    ),
  ).toBe(true);
  expect((await palletTripDetail(operator, second.id)).trip).toMatchObject({
    pending: 7,
    returned: 0,
  });
  expect(await db.stockMovement.count()).toBe(0);
});
it('mantém o saldo sob prestações concorrentes e bloqueia lançamento por outra filial', async () => {
  const { id } = await createPalletTrip(operator, mixed('00030-C', 30), randomUUID());
  const result = await Promise.allSettled([reconcile(id, 20), reconcile(id, 20)]);
  expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const detail = await palletTripDetail(operator, id);
  expect(detail.trip).toMatchObject({ pending: 10, returned: 20 });
  expect(detail.returns).toHaveLength(1);
  await expect(returnPallets(other, id, { quantity: 1 }, randomUUID())).rejects.toThrow();
});
it('filtra por filial, preserva zeros e não presume empréstimo em uma transferência', async () => {
  const input = {
    kind: 'TRANSFER',
    originId: operator.branchId,
    destinationId: other.branchId,
    trip: '00004-F',
    trailer: 'TST0Z20',
    date: '2026-01-30',
    rps: '000045',
    quantity: 4,
  };
  const { id } = await createPalletTrip(operator, input, randomUUID());
  expect((await palletTripDetail(other, id)).trip).toMatchObject({
    rps: '000045',
    trip: '00004-F',
    quantity: 4,
    status: 'TRANSFERRED',
  });
  await expect(palletTripDetail(third, id)).rejects.toThrow();
  expect((await listPalletTrips(third, {})).rows.some((r: any) => r.id === id)).toBe(false);
  expect((await listPalletTrips(other, {})).rows.some((r: any) => r.id === id)).toBe(true);
  await expect(returnPallets(other, id, { quantity: 1 }, randomUUID())).rejects.toThrow();
  await expect(returnPallets(operator, id, { quantity: 1 }, randomUUID())).rejects.toThrow();
  await expect(
    createPalletTrip({ ...operator, role: 'VIEWER' }, mixed('X', 1), randomUUID()),
  ).rejects.toThrow();
});
it('consulta uma saída legada usando o mesmo documento e preserva o lançamento original', async () => {
  const d = await db.dispatch.create({
    include: { items: true },
    data: {
      branchId: operator.branchId,
      code: 'SAIDA-LEGADA',
      trip: 'L-0001',
      date: new Date('2025-01-01'),
      dueDate: new Date('2025-01-30'),
      driverId: driver.id,
      vehicleId: vehicle.id,
      checker: 'Conferente',
      userId: operator.id,
      items: { create: { palletTypeId: palletType.id, quantity: 7 } },
    },
  });
  await db.obligation.create({
    data: {
      branchId: operator.branchId,
      counterpartyId: driver.id,
      kind: 'DRIVER',
      documentId: d.id,
      palletTypeId: palletType.id,
      itemId: d.items[0].id,
      original: 7,
      confirmed: 7,
      dueDate: d.dueDate,
    },
  });
  expect((await palletTripDetail(operator, d.id)).trip).toMatchObject({
    id: d.id,
    trip: 'L-0001',
    legacy: true,
    quantity: 7,
    pending: 7,
  });
  expect((await listPalletTrips(operator, {})).rows.filter((r: any) => r.id === d.id)).toHaveLength(
    1,
  );
  expect(await db.dispatch.count({ where: { id: d.id } })).toBe(1);
  expect(await palletTripDashboard(operator)).toBeTruthy();
  await expect(returnPallets(operator,d.id,{quantity:1},randomUUID())).rejects.toThrow('conferência física');
  expect((await palletTripDetail(operator,d.id)).trip.pending).toBe(7);
});
it('impede registrar a mesma viagem nos controles de viagens e estoque físico',async()=>{
  const input=mixed('REFERENCIA-UNICA',10);
  await createPalletTrip(operator,input,randomUUID());
  await expect(new Ledger().dispatch(operator,{
    driverId:driver.id,vehicleId:vehicle.id,date:new Date(),dueDate:new Date(Date.now()+86400000),
    trip:input.trip,checker:'Teste',items:[{palletTypeId:palletType.id,quantity:10}]
  },randomUUID())).rejects.toThrow('já está registrada');
  expect(await db.dispatch.count({where:{trip:input.trip}})).toBe(0);
});
it('aplica os filtros dos indicadores de transferências e pendências', async () => {
  const { id } = await createPalletTrip(operator, {
    kind: 'TRANSFER', originId: operator.branchId, destinationId: other.branchId,
    trip: 'FILTRO-TRANSFERENCIA', trailer: 'BAU-FILTRO', date: '2026-11-24',
    rps: 'RPS-FILTRO', quantity: 10,
  }, randomUUID());
  expect((await listPalletTrips(operator, { direction: 'sent' })).rows.some((r: any) => r.id === id)).toBe(true);
  expect((await listPalletTrips(operator, { direction: 'received' })).rows.some((r: any) => r.id === id)).toBe(false);
  expect((await listPalletTrips(other, { direction: 'received' })).rows.some((r: any) => r.id === id)).toBe(true);
  const trip = await createPalletTrip(operator, mixed('FILTRO-PENDENTE', 10), randomUUID());
  expect((await listPalletTrips(operator, { outstanding: '1' })).rows.some((r: any) => r.id === trip.id)).toBe(true);
  await reconcile(trip.id, 10);
  expect((await listPalletTrips(operator, { outstanding: '1' })).rows.some((r: any) => r.id === trip.id)).toBe(false);
});
it('registra prestação zero e mantém a dívida atribuída à mesma viagem', async()=>{
  const {id}=await createPalletTrip(operator,mixed('PRESTACAO-ZERO',12),randomUUID());
  const key=randomUUID();
  await reconcile(id,0,key);
  await reconcile(id,0,key);
  const zero=await palletTripDetail(operator,id);
  expect(zero.trip).toMatchObject({quantity:12,pending:12,returned:0,status:'PENDING'});
  expect(zero.returns).toHaveLength(1);
  await expect(reconcile(id,1,key)).rejects.toThrow();
  await reconcile(id,12);
  expect((await palletTripDetail(operator,id)).trip.status).toBe('SETTLED');
});
