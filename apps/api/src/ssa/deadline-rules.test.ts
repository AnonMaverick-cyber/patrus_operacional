import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import dotenv from 'dotenv';
import {Prisma} from '@prisma/client';
import {facts,documentColumns} from './deadlines';
dotenv.config({path:'../../.env',quiet:true});
const url=new URL(process.env.DATABASE_URL!);
if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw Error('Teste exige PostgreSQL local.');
const schema='ssa_deadlines_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
let branch:string;
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{env:process.env,stdio:'pipe'});
 branch=(await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}})).id;
 for(const [number,due,current,delivered] of [
  ['past','2026-11-23',null,null],['today','2026-11-24',null,null],['tomorrow','2026-11-25',null,null],
  ['day2','2026-11-26',null,null],['day3','2026-11-27',null,null],['day7','2026-12-01',null,null],
  ['later','2026-12-02',null,null],['rps',null,null,null],['changed','2026-11-23','2026-11-25',null],
  ['delivered','2026-11-23',null,'2026-11-24']]){
  const data={E:number,F:'01',G:number==='rps'?'RPS':'CT-e',W:due,X:current,Y:delivered,AI:3,AG:1,BB:'TRIP-A',BG:'AAA1A23',BH:'BBB2B34',BD:'Equipe',BF:'FEC - SSA',U:'SSA',AD:'Em Transferência',A:'Em Aberto no Prazo'};
  await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branch}::uuid,${number},${JSON.stringify(data)}::jsonb,now())`;
 }
},60000);
afterAll(async()=>{
 if(/^ssa_deadlines_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');
 await db.$disconnect();
});
const read=(day:string)=>db.$queryRaw<any[]>(Prisma.sql`${facts(branch,day,7)} SELECT ${documentColumns} FROM facts`);
it('classifica todos os limites de prazo, preserva situação original e entrega confirmada',async()=>{
 const rows=Object.fromEntries((await read('2026-11-24')).map(r=>[r.number,r]));
 expect(Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.bucket]))).toEqual({past:'overdue',today:'d0',tomorrow:'d1',day2:'d2',day3:'d3',day7:'d7',later:'other',rps:'none',changed:'d1',delivered:'delivered'});
 expect(rows.past).toMatchObject({deadlineDivergence:true,originalSituation:'Em Aberto no Prazo'});
 expect(rows.changed).toMatchObject({deadlineSource:'Atual',due:'2026-11-25'});
 expect(rows.rps).toMatchObject({days:null,deadlineSource:'Sem prazo'});
 expect(rows.delivered.deadlineStatus).toBe('Entrega confirmada');
});
it('recalcula amanhã e atrasos na virada do dia sem nova importação',async()=>{
 const rows=Object.fromEntries((await read('2026-11-25')).map(r=>[r.number,r]));
 expect(rows.today.bucket).toBe('overdue');expect(rows.tomorrow.bucket).toBe('d0');expect(rows.day2.bucket).toBe('d1');
});
it('consulta prazo original sem substituir o atualizado e identifica comparação',async()=>{
 const rows=await db.$queryRaw<any[]>(Prisma.sql`${facts(branch,'2026-11-24',7,'original')} SELECT ${documentColumns} FROM facts WHERE number='changed'`);
 expect(rows[0]).toMatchObject({due:'2026-11-23',originalDue:'2026-11-23',currentDue:'2026-11-25',bucket:'overdue',deadlineSource:'Original'});
 expect(()=>facts(branch,'2026-11-24',7,'untrusted')).toThrow('Referência');
});
it('totaliza documentos e volumes independentemente com duas carretas por viagem',async()=>{
 const {trips}=await import('./queries');
 const {items}=await trips(branch,{});
 expect(items).toHaveLength(1);
 expect(items[0]).toMatchObject({docs:9,volumes:27,cte:8,rps:1,trailer1:'AAA1A23',trailer2:'BBB2B34'});
 const totals=Object.values(items[0].buckets) as {docs:number;volumes:number}[];
 expect(totals.reduce((s,r)=>s+r.docs,0)).toBe(9);expect(totals.reduce((s,r)=>s+r.volumes,0)).toBe(27);
});
