import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { afterAll,beforeAll,expect,it } from 'vitest';
import type { Actor } from '../access';

const url = new URL(process.env.DATABASE_URL!);
if (url.toString() !== process.env.PATRUS_TEST_DATABASE_URL) throw Error('Banco isolado de teste obrigatório.');
url.searchParams.set('schema','scheduling_automation_'+randomUUID().replaceAll('-',''));
process.env.DATABASE_URL=url.toString();
const { db } = await import('../db');
const { configureAutomation,automationHistory,runSchedulingAutomation,readAutomationAlert } = await import('./scheduling-automation');
let admin:Actor, reviewer:Actor, documentId:string;
const rule = (kind:string) => ({kind,name:kind,description:'',enabled:true,priority:'alta',
  reviewer:kind==='changed'?null:reviewer.id,revision:0});

beforeAll(async()=>{
  execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{stdio:'pipe'});
  const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
  [admin,reviewer]=await Promise.all(['ADMIN','OPERATOR'].map(role=>db.user.create({data:{
    name:role,username:role,role,email:role+'@example.invalid',passwordHash:'unused',branchId:branch.id,
  }})));
  const [doc]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
    VALUES (${branch.id}::uuid,'doc','{"BL":" Origem ","E":"001"}',now()) RETURNING id`;
  documentId=doc.id;
},60000);
afterAll(()=>db.$disconnect());

it('configura revisões com permissão e bloqueia atualização obsoleta',async()=>{
  await expect(configureAutomation(reviewer,rule('client'))).rejects.toMatchObject({status:403});
  await configureAutomation(admin,rule('client'));
  await expect(configureAutomation(admin,rule('client'))).rejects.toMatchObject({status:409});
});

it('deduplica clientes por documento e logins por filial sob jobs concorrentes',async()=>{
  await configureAutomation(admin,rule('user'));
  await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
    VALUES (${admin.branchId}::uuid,'other','{"BL":"ORIGEM"}',now())`;
  await Promise.all([runSchedulingAutomation(admin.branchId),runSchedulingAutomation(admin.branchId)]);
  expect((await automationHistory(reviewer,{kind:'client'})).items).toHaveLength(2);
  const inbox=await automationHistory(reviewer,{kind:'user'});
  expect(inbox.items).toHaveLength(1);
  await expect(readAutomationAlert(admin,inbox.items[0].id)).rejects.toMatchObject({status:404});
  await readAutomationAlert(reviewer,inbox.items[0].id);
  await readAutomationAlert(reviewer,inbox.items[0].id);
  expect((await automationHistory(reviewer,{kind:'user',unread:'1'})).items).toHaveLength(0);
});

it('captura versões distintas durante acompanhamento e mantém o destinatário após transferência',async()=>{
  await configureAutomation(admin,rule('changed'));
  async function update(value:string) {
    await db.$executeRaw`UPDATE logistics_documents SET data=data || jsonb_build_object('AL',${value}::text),
      version=version+1 WHERE id=${documentId}::uuid`;
  }
  await update('Antes da atribuição');
  await db.$executeRaw`INSERT INTO ssa_scheduling_work(branch_id,document_id,owner_id,version)
    VALUES (${admin.branchId}::uuid,${documentId}::uuid,${reviewer.id}::uuid,1)`;
  await update('Primeira');
  await update('Segunda');
  await update('Segunda');
  await db.$executeRaw`UPDATE ssa_scheduling_work SET owner_id=${admin.id}::uuid WHERE document_id=${documentId}::uuid`;
  expect((await automationHistory(reviewer,{kind:'changed'})).items).toHaveLength(0);
  await runSchedulingAutomation(admin.branchId);
  await runSchedulingAutomation(admin.branchId);
  expect((await automationHistory(reviewer,{kind:'changed'})).items).toHaveLength(2);
  expect((await automationHistory(admin,{kind:'changed'})).items).toHaveLength(0);
});
