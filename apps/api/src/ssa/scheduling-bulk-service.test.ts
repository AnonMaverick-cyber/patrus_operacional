import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { afterAll,beforeAll,expect,it } from 'vitest';
import type { Actor } from '../access';

const url = new URL(process.env.PATRUS_TEST_DATABASE_URL!);
if (process.env.DATABASE_URL !== url.toString()) throw Error('Banco isolado obrigatório.');
url.searchParams.set('schema','scheduling_bulk_'+randomUUID().replaceAll('-',''));
process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
const {previewSchedulingBulk:preview,confirmSchedulingBulk:confirm}=await import('./scheduling-bulk-service');
const {readSchedulingWork:read,changeSchedulingWork:change}=await import('./scheduling-work');
let admin:Actor, supervisor:Actor;
beforeAll(async()=>{
  execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{stdio:'pipe'});
  const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
  async function user(role:string) {
    return db.user.create({data:{name:role,username:role,email:role+'@example.invalid',role,branchId:branch.id,passwordHash:'unused'}});
  }
  admin=await user('ADMIN'); supervisor=await user('SUPERVISOR');
},60000);
afterAll(()=>db.$disconnect());
async function doc(number:string) {
  const [row]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
    VALUES (${admin.branchId}::uuid,${randomUUID()},${JSON.stringify({E:number,G:'CT-e'})}::jsonb,now()) RETURNING id`;
  return row.id;
}
function selected(id:string,version:number,command:object){
  return {scope:{kind:'selected',items:[{id,version}]},command};
}
async function run(id:string,version:number,command:object) {
  const {previewId}=await preview(admin,selected(id,version,command));
  return confirm(admin,{previewId});
}

it('congela todos os filtrados além da página e relata conflito individual',async()=>{
  const a=await doc('GRUPO1'), b=await doc('GRUPO2');
  const batch=await preview(supervisor,{scope:{kind:'filtered',filters:{q:'GRUPO',page:2,pageSize:1}},command:{action:'priority',priority:'Alta'}});
  expect(batch).toMatchObject({total:2,eligible:2});
  const later=await doc('GRUPO3');
  await change(admin,b,{action:'comment',note:'Concorrente',version:0});
  await expect(confirm(admin,{previewId:batch.previewId})).rejects.toMatchObject({status:400});
  const result=await confirm(supervisor,{previewId:batch.previewId});
  expect(result).toMatchObject({applied:1,failed:1});
  expect(result.items).toContainEqual(expect.objectContaining({id:b,outcome:'conflict'}));
  expect((await read(admin,a)).history[0]).toMatchObject({action:'priority',current:{priority:'Alta'}});
  expect((await read(admin,later)).version).toBe(0);
});

it('restaura motivo e status com nova versão e mantém responsável',async()=>{
  const id=await doc('RESTAURAR');
  await change(admin,id,{action:'claim',version:0});
  await run(id,1,{action:'status',status:'Não localizado',reason:'Outro'});
  await run(id,2,{action:'clear'});
  await expect(preview(supervisor,selected(id,3,{action:'restore'}))).rejects.toMatchObject({status:403});
  await run(id,3,{action:'restore'});
  expect(await read(admin,id)).toMatchObject({version:4,ownerId:admin.id,status:'Não localizado',reason:'Outro'});
  expect((await read(admin,id)).history.map(h=>h.action)).toEqual(['restore','clear','status','claim']);
  await run(id,4,{action:'complete'});
  expect(await read(admin,id)).toMatchObject({version:5,status:'Resolvido'});
  await run(id,5,{action:'reopen'});
  expect(await read(admin,id)).toMatchObject({version:6,status:'Pendente'});
});

it('dois pedidos de apoio concorrentes criam apenas um evento e uma notificação',async()=>{
  const id=await doc('APOIO');
  const body=selected(id,0,{action:'support',targetId:supervisor.id,note:'Revisar documento'});
  const {previewId}=await preview(admin,body);
  const results=await Promise.all([confirm(admin,{previewId}),confirm(admin,{previewId})]);
  expect(results.map(r=>r.applied).sort()).toEqual([0,1]);
  expect(await db.notification.count({where:{userId:supervisor.id}})).toBe(1);
  expect(await read(admin,id)).toMatchObject({version:1,history:[{action:'support'}]});
  expect(await preview(admin,body)).toMatchObject({eligible:0});
  await expect(preview({...admin,role:'OPERATOR'},body)).rejects.toMatchObject({status:403});
});
