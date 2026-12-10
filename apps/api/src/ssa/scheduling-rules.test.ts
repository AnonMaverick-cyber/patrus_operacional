import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Actor } from '../access';

const schema = 'ssa_rules_test_' + randomUUID().replaceAll('-', '');
const url = new URL(process.env.PATRUS_TEST_DATABASE_URL!);
url.searchParams.set('schema',schema);
process.env.DATABASE_URL=url.toString();
const {db} = await import('../db');
const {SchedulingRulesController} = await import('./scheduling-rules-controller');
const controller = new SchedulingRulesController();
let actor:Actor, other:Actor;
const req = (a:Actor) => ({actor:{...a,branch:{code:'SSA'}}});
const set = (a:Actor,sourceUser:string,classification:string,revision=0,needsReview=false) =>
  controller.edit(req(a),{sourceUser,classification,revision,needsReview});
const history = async (a:Actor,sourceUser:string) => (await controller.history(req(a),{sourceUser})).items;
const doc = (a:Actor,id:string,data:Record<string,string>) =>
  db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
    VALUES(${a.branchId}::uuid,${id},${JSON.stringify(data)}::jsonb,now())`;

beforeAll(async()=>{
  execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{env:process.env,stdio:'pipe'});
  async function user(code:string) {
    const branch=await db.branch.create({data:{code,name:code,city:'Teste'}});
    return db.user.create({data:{username:'rules-'+code,name:'Autora '+code,email:code+'@example.invalid',
      branchId:branch.id,role:'ADMIN',passwordHash:'unused'}});
  }
  actor=await user('SSA');other=await user('FEC');
},60000);
afterAll(async()=>{
  await db.$disconnect();
});

it('descobre o primeiro usuário alterou, normaliza ocorrências e conta apenas a base operacional da filial',async()=>{
  await doc(actor,'d1',{BL:' Teste\u00a0Um ',BM:'Incluiu',AL:'10 - ENTREGA\r\n PROGRAMADA para amanhã','Usuário alterou6':'Outro'});
  await doc(actor,'d2',{BL:'teste um',AL:'Coleta programada',AD:'Entrega programada'});
  await doc(actor,'empty',{BL:'\t',BM:'Outro'});
  await doc(other,'outro',{BL:'Teste Um',AL:'entrega programada'});
  for(const state of ['missing','historical','inactive']){
    await doc(actor,state,{BL:'Fora'});
  }
  await db.$executeRaw`UPDATE logistics_documents SET missing=(composite_key='missing'),
    historical_only=(composite_key='historical'),active=(composite_key<>'inactive') WHERE branch_id=${actor.branchId}::uuid`;
  expect(await controller.list(req(actor))).toEqual([expect.objectContaining({key:'teste um',documents:2,
    programmed:1,classification:'UNCLASSIFIED',needsReview:true,revision:0})]);
  await set(actor,'Teste Um','SIM');
  expect(await controller.list(req(other))).toEqual([expect.objectContaining({key:'teste um',documents:1,
    classification:'UNCLASSIFIED',needsReview:true})]);
  await doc(actor,'novo',{BL:'Novo'});
  const included = await db.$queryRaw<{id:string}[]>`SELECT d.composite_key AS id FROM logistics_documents d
    LEFT JOIN ssa_scheduling_rules r ON r.branch_id=d.branch_id AND r.source_user_key=ssa_scheduling_user_key(d.data->>'BL')
    WHERE d.branch_id=${actor.branchId}::uuid AND r.classification='SIM' ORDER BY id`;
  expect(included.map(r=>r.id)).toEqual(['d1','d2']);
});

it('separa revisão de classificação, registra antes/depois, rejeita edição desatualizada e preserva regra sem movimento',async()=>{
  await doc(actor,'revisar',{BL:'Revisar'});
  await set(actor,'Revisar','NAO');
  await set(actor,'REVISAR','NAO',1,true);
  await expect(set(actor,'Revisar','SIM',1)).rejects.toMatchObject({status:409});
  await set(actor,'Revisar','UNCLASSIFIED',2,false);
  await set(actor,'Revisar','UNCLASSIFIED',3,false);
  await db.$executeRaw`UPDATE logistics_documents SET data='{}' WHERE branch_id=${actor.branchId}::uuid AND composite_key='revisar'`;
  expect(await controller.list(req(actor))).toContainEqual(expect.objectContaining({key:'revisar',documents:0,
    needsReview:false,classification:'UNCLASSIFIED',revision:3}));
  const events=await history(actor,'revisar');
  expect(events.map(e=>e.after.revision)).toEqual([3,2,1]);
  expect(events[1]).toMatchObject({before:{classification:'NAO',needsReview:false},after:{classification:'NAO',
    needsReview:true,actorName:actor.name,origin:'manual'}});
  expect(await history(other,'revisar')).toEqual([]);
  await expect(set(other,'Revisar','SIM')).rejects.toMatchObject({status:404});
});

it('serializa duas primeiras decisões para o mesmo usuário sem perda de histórico',async()=>{
  await doc(actor,'disputa',{BL:'Concorrente'});
  const result=await Promise.allSettled([set(actor,'Concorrente','SIM'),set(actor,'Concorrente','NAO')]);
  expect(result.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(result.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
  expect(await history(actor,'concorrente')).toHaveLength(1);
});

it('confere e aplica o controle antigo de modo atômico, inclusive para login sem movimento',async()=>{
  const text='Usuário alterou\tExibir\tDocs na base\r\nLegado A\tNÃO\t12\r\nLegado B\tSIM\t1';
  const preview=await controller.legacy(req(actor),{text});
  expect(preview.changes).toHaveLength(2);
  expect(await history(actor,'Legado A')).toEqual([]);
  await expect(controller.legacy(req(other),{text,previewHash:preview.previewHash})).rejects.toMatchObject({status:409});
  await expect(controller.legacy(req(actor),{text:text.replace('NÃO','SIM'),previewHash:preview.previewHash})).rejects.toMatchObject({status:409});
  await controller.legacy(req(actor),{text,previewHash:preview.previewHash});
  expect(await controller.legacy(req(actor),{text})).toMatchObject({changes:[],unchanged:2});
  expect(await history(actor,'Legado A')).toMatchObject([{after:{classification:'NAO',origin:'planilha'}}]);
  const next=text.replace('NÃO','SIM').replace('Legado B','Legado C');
  const stale=await controller.legacy(req(actor),{text:next});
  await set(actor,'Legado A','NAO',1,true);
  await expect(controller.legacy(req(actor),{text:next,previewHash:stale.previewHash})).rejects.toMatchObject({status:409});
  expect(await history(actor,'Legado C')).toEqual([]);
  for(const bad of ['A\tTalvez','A\tSIM\na\tNÃO','Usuário alterou\tExibir']){
    await expect(controller.legacy(req(actor),{text:bad})).rejects.toMatchObject({status:400});
  }
});

it('impõe permissões no servidor e recusa filial e autoria fornecidas pelo cliente',async()=>{
  const viewer={...actor,role:'VIEWER'};
  await expect(controller.list(req(viewer))).resolves.toBeInstanceOf(Array);
  await expect(set(viewer,'Teste Um','SIM')).rejects.toMatchObject({status:403});
  await expect(controller.legacy(req(viewer),{text:'abc\tSIM'})).rejects.toMatchObject({status:403});
  expect(()=>controller.list({actor:{...actor,branch:{code:'FEC'}}})).toThrow('Salvador');
  await expect(controller.edit(req(actor),{sourceUser:'Teste Um',classification:'SIM',needsReview:false,
    revision:0,branchId:other.branchId,actorName:'Falso'})).rejects.toMatchObject({status:400});
});
