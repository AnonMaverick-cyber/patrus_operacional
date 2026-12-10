import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { Actor } from '../access';

// The suite's setup verifies PATRUS_TEST_DATABASE_URL against its disposable PostgreSQL instance.
const url = new URL(process.env.PATRUS_TEST_DATABASE_URL!);
const schema = 'scheduling_queue_test_' + randomUUID().replaceAll('-', '');
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
const { db } = await import('../db');
const { SchedulingQueueController } = await import('./scheduling-queue-controller');
const { listSchedulingQueue, exportSchedulingQueue } = await import('./scheduling-queue');
const controller = new SchedulingQueueController();
const recipientTax = '04.252.011/0001-10';
const alphaTax = '12.ABC.345/01DE-35';
const accessKey = '0' + '1'.repeat(42) + '0';
let actor: Actor, colleague: Actor, foreign: string, identified: string, client: string;
const page = (q: Record<string, unknown> = {}) => listSchedulingQueue(actor, q);

async function document(branch: string, data: Record<string, string | null>, options: {
  active?: boolean; historical?: boolean; missing?: boolean; key?: string;
} = {}) {
  const [doc] = await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents
    (branch_id,composite_key,reference_at,data,active,historical_only,missing,access_key)
    VALUES(${branch}::uuid,${randomUUID()},now(),${JSON.stringify(data)}::jsonb,${options.active ?? true},
      ${options.historical ?? false},${options.missing ?? false},${options.key ?? null}) RETURNING id`;
  return doc.id;
}
beforeAll(async () => {
  execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{stdio:'pipe'});
  const branch = await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
  foreign = (await db.branch.create({data:{code:'EXT',name:'Outra',city:'Outra'}})).id;
  const makeUser = (name: string) => db.user.create({ data: {username:name,name,email:name+'@example.invalid',
    role:'ADMIN',branchId:branch.id,passwordHash:'disabled',mustChangePassword:false} });
  actor = await makeUser('Operador');
  colleague = await makeUser('Colega');
  const [customer] = await db.$queryRaw<{id:string}[]>`INSERT INTO ssa_scheduling_clients
    (branch_id,cnpj_normalized,legal_name,origin,updated_by) VALUES
    (${branch.id}::uuid,'04252011000110','Cliente Matriz','MANUAL',${actor.id}::uuid) RETURNING id`;
  client = customer.id;
  await db.$executeRaw`INSERT INTO ssa_scheduling_clients(branch_id,cnpj_normalized,legal_name,origin,updated_by)
    VALUES (${foreign}::uuid,'12ABC34501DE35','Outra filial','MANUAL',${actor.id}::uuid)`;
  await db.$executeRaw`INSERT INTO ssa_scheduling_rules(branch_id,source_user_key,source_user,classification,needs_review,revision)
    VALUES (${branch.id}::uuid,'ana','Ana','SIM',false,1),(${branch.id}::uuid,'bia','Bia','NAO',false,1)`;
  const row = {G:'CT-e',E:'0001',F:'1',AE:'SSA',V:'2026-12-01T10:00:00',W:'2026-12-05',X:'2026-12-10T18:30:00',
    O:recipientTax,N:' =2+2',BL:' Ana ',AL:null};
  identified = await document(branch.id,row,{key:accessKey});
  const programmed = await document(branch.id,{...row,G:'RPS',BL:'ANA',E:'0002',AL:'Anterior · Éntrega\u00a0\r\nPROGRÁMADA p/ amanhã'});
  const invalid = await document(branch.id,{...row,E:'0003',O:'04252011000111',J:recipientTax,Q:recipientTax,M:recipientTax,
    N:'Cliente Matriz',BL:'Bia',BM:'Ana',AL:'programada'});
  await document(branch.id,{...row,E:'0004',G:'RPS',BL:'Nova',O:alphaTax});
  await document(branch.id,{...row,E:'0005',G:'Outros',BL:null,O:null});
  await document(branch.id,{...row,E:'0006',G:null,O:'',BL:'Bia'});
  await document(branch.id,row,{missing:true}); await document(branch.id,row,{historical:true});
  await document(branch.id,row,{active:false}); await document(foreign,row);
  await db.$executeRaw`INSERT INTO ssa_scheduling_work(branch_id,document_id,owner_id,status,version)
    VALUES (${branch.id}::uuid,${identified}::uuid,${actor.id}::uuid,'Em análise',1),
      (${branch.id}::uuid,${programmed}::uuid,${actor.id}::uuid,'Resolvido',2),
      (${branch.id}::uuid,${invalid}::uuid,${colleague.id}::uuid,'Pendente',1)`;
}, 60000);
afterAll(async () => {
  if (/^scheduling_queue_test_[a-f0-9]{32}$/.test(schema)) await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');
  await db.$disconnect();
});

it('pagina CT-e antes de RPS e mantém totais e facetas quando a página está vazia', async () => {
  const result = await page({pageSize:'2'});
  expect(result.items.map(r=>r.number)).toEqual(['0001','0003']);
  expect(result.indicators).toEqual({total:5,cte:2,rps:1,other:1,unknown:1,programmed:0,identified:1,unidentified:4});
  expect(result.items[0]).toMatchObject({id:identified,customerId:client,match:'identified',ownerName:'Operador',status:'Em análise',version:1});
  expect(result.items[0]).not.toHaveProperty('accessKey');
  expect(result.items[1]).toMatchObject({match:'invalid',customerId:null});
  expect(result.sourceUsers.map(r=>[r.name.toLowerCase(),r.count,r.classification])).toEqual([
    ['ana',2,'SIM'],['bia',2,'NAO'],['nova',1,'UNCLASSIFIED']]);
  expect((await page({page:2,pageSize:2})).items.map(r=>r.type)).toEqual(['RPS','OTHER']);
  const empty = await page({page:99});
  expect(empty).toMatchObject({total:5,items:[],owners:result.owners,sourceUsers:result.sourceUsers});
  expect(result.statuses.sort()).toEqual(['Em análise','Pendente','Resolvido']);
});

it('filtra a regra SIM explícita e normaliza ocorrência composta, logins e listas de exclusão', async () => {
  expect((await page({sourceUserRule:'SIM'})).items.map(r=>r.id)).toEqual([identified]);
  expect((await page({programmed:'only'})).items.map(r=>r.number)).toEqual(['0002']);
  expect((await page({programmed:'all',sourceUser:['ANA','Bia'],excludeSourceUser:'aNa'})).items.map(r=>r.number)).toEqual(['0003','0006']);
  expect((await page({sourceUserRule:'UNCLASSIFIED',excludeSourceUser:'nova'})).items.map(r=>r.number)).toEqual(['0005']);
});

it('usa apenas o CNPJ do destinatário, valida o DV e distingue cadastro de outra filial e campos ausentes', async () => {
  expect((await page({match:'unregistered'})).items.map(r=>r.cnpj)).toEqual([alphaTax]);
  expect((await page({match:'missing'})).total).toBe(2);
  expect((await page({match:'unidentified'})).total).toBe(4);
  expect((await page({q:'04252011000110'})).items.map(r=>r.id)).toEqual([identified]);
  expect((await page({match:'identified',q:'matriz'})).items.map(r=>r.id)).toEqual([identified]);
});

it('combina filas pessoais, da equipe, disponíveis e concluídas com datas e ordenação', async () => {
  expect((await page({queue:'mine',ownerId:actor.id,status:'Em análise'})).items.map(r=>r.id)).toEqual([identified]);
  expect((await page({queue:'others',unit:'ssa',issuedFrom:'2026-12-01',issuedTo:'2026-12-01',dueFrom:'2026-12-10',dueTo:'2026-12-10'})).total).toBe(1);
  expect((await page({dueTo:'2026-12-05'})).total).toBe(0);
  expect((await page({queue:'team',programmed:'all'})).total).toBe(2);
  expect((await page({queue:'available',sort:'number',direction:'desc'})).items.map(r=>r.number)).toEqual(['0006','0005','0004']);
  expect((await page({queue:'completed',programmed:'all'})).items.map(r=>r.number)).toEqual(['0002']);
});

it('reavalia campos importados e conserva a identidade da tratativa', async () => {
  await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AL}','"entrega programada"') WHERE id=${identified}::uuid`;
  try {
    expect((await page({queue:'mine'})).total).toBe(0);
    expect((await page({queue:'mine',programmed:'only'})).items[0]).toMatchObject({id:identified,version:1,status:'Em análise',ownerId:actor.id});
  } finally { await db.$executeRaw`UPDATE logistics_documents SET data=data-'AL' WHERE id=${identified}::uuid`; }
});

it('protege chave, filial, CSV integral e parâmetros inválidos', async () => {
  const viewer = {...actor,role:'VIEWER'};
  await expect(listSchedulingQueue(viewer,{q:accessKey})).rejects.toThrow(/permissão/);
  await expect(listSchedulingQueue(viewer,{includeAccessKey:'1'})).rejects.toThrow(/permissão/);
  await expect(exportSchedulingQueue(viewer,{})).rejects.toThrow(/permissão/);
  expect(() => controller.list({actor:{...actor,branch:{code:'EXT'}}},{})).toThrow(/Salvador/);
  expect((await page({q:accessKey,includeAccessKey:'1'})).items[0].accessKey).toBe(accessKey);
  for (const query of [{page:0},{pageSize:201},{sort:'xxx'},{issuedFrom:'2026-02-30'},{dueFrom:'2026-12-10',dueTo:'2026-11-10'}])
    await expect(page(query)).rejects.toThrow();
  const csv = await exportSchedulingQueue(actor,{page:99,pageSize:1,type:'CTE'});
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(csv.split('\r\n')).toHaveLength(3);
  expect(csv).toContain('"0001"'); expect(csv).toContain('"0003"');
  expect(csv).toContain('"\'=2+2"'); expect(csv).not.toContain(accessKey);
  expect(await exportSchedulingQueue(actor,{q:accessKey,includeAccessKey:'1'})).toContain('"'+accessKey+'"');
});

it('confirma apenas os clientes revisados e conserva o histórico e a fila ao editar a razão',async()=>{
  const {parseClientRows,previewClients,applyClients}=await import('./scheduling-clients-import');
  const {clientDetails,writeClient}=await import('./scheduling-clients');
  const rows=await parseClientRows([
    {row:1,cells:['CNPJ','Razão','AGENDADO']},
    {row:2,cells:[recipientTax,'Nova razão','SIM']},
    {row:3,cells:['00000000000000','Inválido','SIM']},
  ]);
  const batch=await previewClients(actor,'clientes.xlsx',rows);
  await expect(applyClients(actor,batch.id,{lines:[2,3]})).rejects.toThrow();
  await applyClients(actor,batch.id,{lines:[2]});
  await applyClients(actor,batch.id,{lines:[2]});
  const detail=await clientDetails(actor.branchId,client,{});
  expect(detail.client.legal_name).toBe('Nova razão');
  expect(detail.history.total).toBe(2);
  expect((await page({clientId:client})).items.map(d=>d.id)).toEqual([identified]);
  await writeClient(actor,{version:2,status:'INACTIVE'},client);
  expect((await page({clientId:client})).items[0].customerStatus).toBe('INACTIVE');
});
