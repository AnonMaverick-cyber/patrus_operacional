import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';

const url=new URL(process.env.DATABASE_URL!);
if(!process.env.PATRUS_TEST_ROOT||!['localhost','127.0.0.1'].includes(url.hostname))throw Error('Use o executor de testes isolado.');
url.searchParams.set('schema','origin_'+randomUUID().replaceAll('-',''));process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
beforeAll(()=>execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{stdio:'pipe'}),60000);
afterAll(()=>db.$disconnect());

it('reconhece siglas explícitas sem cadastro de filiais e mantém toda a chave e ambiguidades',async()=>{
  const branch=randomUUID(),run=randomUUID(),actor=randomUUID();
  await db.branch.create({data:{id:branch,code:'SSA',name:'Salvador',city:'Salvador'}});
  await db.$executeRaw`INSERT INTO ssa_unshipped_runs(id,branch_id,actor_id,filename,hash,report) VALUES(${run}::uuid,${branch}::uuid,${actor}::uuid,'sintetico.xlsx','teste','{}')`;
  const payload=JSON.stringify({document_number:'00042',document_series:'01',document_type:'CT-e',origin_branch:'TST'});
  await db.$executeRaw`INSERT INTO ssa_unshipped_rows(run_id,line,document_key,payload,raw_cells,rules) VALUES(${run}::uuid,2,'teste',${payload}::jsonb,'{}','{}')`;
  const count=async()=> (await db.$queryRaw<{matches:number}[]>`SELECT matches FROM ssa_unshipped_matches WHERE run_id=${run}::uuid`)[0].matches;
  const add=async(key:string,C:string,F='01',G='CT-e')=>{
    const data=JSON.stringify({C,E:'00042',F,G});
    await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branch}::uuid,${key},${data}::jsonb,now())`;
  };
  await add('outra','Cidade - OUT');await add('serie','Cidade - TST','02');await add('tipo','Cidade - TST','01','RPS');
  await add('texto','TST em outra cidade');await add('sufixo','Cidade - TST extra');
  expect(await count()).toBe(0);
  await add('correto','Cidade Sintética - TST');expect(await count()).toBe(1);
  await add('duplicado','TST');expect(await count()).toBe(2);
  expect(await db.branch.count()).toBe(1);
  expect(await db.branch.count({where:{code:'TST'}})).toBe(0);
});
