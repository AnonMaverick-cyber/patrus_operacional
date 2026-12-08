import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {bahiaDay,conditions} from './deadlines';

const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Os testes do quadro exigem PostgreSQL local.');
const schema='ssa_board_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
const {documents}=await import('./queries');
const {treat}=await import('./care');
const {SsaOperationsController}=await import('./operations-controller');
let actor:any,operator:any,outsider:any,untreated:string,active:string;
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{env:process.env,stdio:'pipe'});
 const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
 const foreign=await db.branch.create({data:{code:'FEC',name:'Feira',city:'Feira'}});
 const user=async(name:string,role:string,branchId:string)=>({...await db.user.create({data:{username:name,name,email:name+'@example.invalid',role,branchId,passwordHash:'unused',mustChangePassword:false,permissions:{}}}),branch:{code:'SSA'}});
 actor=await user('supervisor-board','ADMIN',branch.id);operator=await user('operator-board','OPERATOR',branch.id);outsider=await user('foreign-board','OPERATOR',foreign.id);
 for(let index=0;index<41;index++){
  const data={E:'UNTREATED-'+index,F:'1',G:'CT-e',AI:1,AG:1,AD:'Em Transferência',AE:'SSA',BB:'BOARD-TRIP',W:bahiaDay()};
  const [row]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branch.id}::uuid,${'untreated-'+index},${JSON.stringify(data)}::jsonb,now()) RETURNING id`;
  if(index===0)untreated=row.id;
 }
 for(const status of ['analysis','awaiting_unloading','awaiting_branch','awaiting_appointment','awaiting_client','awaiting_resolution','action_taken','resolved']){
  const data={E:status,F:'1',G:'RPS',AI:2,AG:1,AD:'Em Transferência',AE:'SSA',W:bahiaDay()};
  const [row]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branch.id}::uuid,${status},${JSON.stringify(data)}::jsonb,now()) RETURNING id`;
  await treat(actor,{documents:[row.id],status,note:'Tratamento inicial do ensaio'});
  if(status==='action_taken')active=row.id;
 }
 const data={E:'FOREIGN',F:'1',G:'RPS',AI:10,W:bahiaDay()};
 await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${foreign.id}::uuid,'foreign',${JSON.stringify(data)}::jsonb,now())`;
},60000);
afterAll(async()=>{if(/^ssa_board_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();});

it('particiona as seis etapas sem sobreposição e pagina a população sem tratamento',async()=>{
 const expected={none:41,analysis:1,awaiting_unloading:1,awaiting_branch:1,active:4,resolved:1};
 const ids=new Set<string>();
 for(const [treatment,total] of Object.entries(expected)){
  const result=await documents(actor.branchId,{filter:'critical',treatment,pageSize:100});
  expect(result.total).toBe(total);
  for(const row of result.items){expect(ids.has(row.id)).toBe(false);ids.add(row.id);}
 }
 expect(ids.size).toBe(49);
 const page=await documents(actor.branchId,{filter:'open',treatment:'none',page:2,pageSize:40});
 expect(page.total).toBe(41);expect(page.items).toHaveLength(1);
 expect((await documents(outsider.branchId,{filter:'open',treatment:'none'})).items.map(row=>row.number)).toEqual(['FOREIGN']);
 expect(()=>conditions({treatment:'not-a-stage'})).toThrow('Tratamento');
});
it('move o documento pelo último evento sem apagar o histórico e protege atribuição e filial',async()=>{
 await expect(treat(operator,{documents:[untreated],status:'analysis',assigneeId:actor.id,note:'Atribuição sem aprovação'})).rejects.toThrow();
 await expect(treat(actor,{documents:[untreated],status:'analysis',assigneeId:outsider.id,note:'Responsável de outra filial'})).rejects.toThrow('indisponível');
 const before=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM ssa_treatments WHERE document_id=${active}::uuid`;
 await treat(actor,{documents:[active],status:'analysis',assigneeId:operator.id,note:'Reavaliar providência e preservar histórico',dueAt:new Date(Date.now()+3600000).toISOString()});
 expect((await documents(actor.branchId,{filter:'open',treatment:'active',id:active})).total).toBe(0);
 expect((await documents(actor.branchId,{filter:'open',treatment:'analysis',id:active})).items[0]).toMatchObject({assigneeId:operator.id,treatment:'analysis'});
 const after=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM ssa_treatments WHERE document_id=${active}::uuid`;
 expect(after[0].n).toBe(before[0].n+1);
 await expect(treat(outsider,{documents:[active],status:'resolved',note:'Documento de outra filial'})).rejects.toThrow('filial');
 const controller=new SsaOperationsController();
 expect(()=>controller.treat({actor:{...operator,permissions:{'operational:treat':false}}},{documents:[untreated],status:'analysis',note:'Acesso negado'})).toThrow('autorização');
});

it('explica a regra do cliente e a prioridade manual quando o documento está sem prazo',async()=>{
 const branch=actor.branchId;
 const data={E:'TESTE-SEM-PRAZO',F:'1',G:'CT-e',O:'00000000000001'};
 const [doc]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
   VALUES(${branch}::uuid,'teste-sem-prazo',${JSON.stringify(data)}::jsonb,now()) RETURNING id`;
 await db.setting.create({data:{key:'ssa-rules:'+branch,value:{customerPriorities:[{
  party:'recipient',document:data.O,active:true,priority:'P1',reason:'Janela contratual de teste',
 }]}}});
 const list=()=>documents(branch,{id:doc.id,filter:'open',measureFilter:'critical'});
 expect((await list()).items[0]).toMatchObject({priority:'P1',due:null,deadlineSource:'Sem prazo',
  priorityExplanation:'Regra do cliente: Janela contratual de teste'});
 const {overridePriority}=await import('./care');
 await overridePriority(actor,{documentId:doc.id,priority:'P0',note:'Conferência manual de teste'});
 expect((await list()).items[0]).toMatchObject({priority:'P0',due:null,
  priorityExplanation:'Prioridade definida manualmente · Conferência manual de teste'});
});

it('continua a tratativa atual, preserva o responsável e rejeita uma versão desatualizada',async()=>{
 const doc=untreated;
 const load=async()=>(await documents(actor.branchId,{id:doc,filter:'open',measureFilter:'critical'})).items[0];
 expect((await load()).latestTreatment).toBeNull();
 await treat(actor,{documents:[doc],previousTreatmentId:null,assigneeId:actor.id,status:'analysis',note:'Conferir documento',nextAction:'Conferir janela'});
 const previous=(await load()).latestTreatment;
 expect(previous).toMatchObject({assignee:actor.name,nextAction:'Conferir janela'});
 const continuation={documents:[doc],previousTreatmentId:previous.id,assigneeId:actor.id,status:'action_taken',note:'Janela conferida',nextAction:'Acompanhar descarga'};
 await treat(operator,continuation);
 expect((await load()).latestTreatment).toMatchObject({assignee:actor.name,nextAction:'Acompanhar descarga'});
 await expect(treat(operator,continuation)).rejects.toThrow('tratativa mudou');
 const {rows}=await (await import('./care')).treatments(actor,doc) as {rows:{next_action:string}[]};
 expect(rows.map(r=>r.next_action)).toEqual(['Acompanhar descarga','Conferir janela']);
});
