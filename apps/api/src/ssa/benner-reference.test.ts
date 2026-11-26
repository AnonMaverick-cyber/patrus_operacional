import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {readFile,copyFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import * as XLS from '@e965/xlsx';
import {readLogistics} from './import-reader';
dotenv.config({path:'../../.env',quiet:true});
const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Teste exige banco local.');
const schema='ssa_benner_test_'+randomUUID().replaceAll('-','');url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
process.env.STORAGE_PATH='.local/test-storage/'+schema;
const {db}=await import('../db');
const {enqueue,processImport,batchDetail,publishImport,uploadDirectory}=await import('./import-service');
const {importCustomers}=await import('./workspaces');
const file=process.env.SSA_CONTROL_REFERENCE_XLSX||path.resolve('../../.local/fixtures/benner/GESTÃO DE VIAGENS (1).xlsx');
let actor:any;
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const branch=await db.branch.create({data:{code:'SSA',name:'SSA',city:'Salvador'}});
 actor=await db.user.create({data:{username:'benner-reference',name:'Teste',email:'benner@example.invalid',role:'ADMIN',branchId:branch.id,passwordHash:'disabled',mustChangePassword:false}});
},60000);
afterAll(async()=>{if(/^ssa_benner_test_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();});
it.skipIf(!existsSync(file))('confere as 14 abas/81 colunas e os valores da versão efetivamente fornecida',async()=>{
 const bytes=await readFile(file),sha=createHash('sha256').update(bytes).digest('hex');
 // The local workbook is a different extraction from the 11,811-row reference.
 expect(sha,'A massa real mudou; conferir novo retrato antes de atualizar os números de homologação.').toBe('044fa9ad3197c128ab4dfa6923ee0f1dc58fe609ae7ab5aea62ac165c0919ff8');
 const book=XLS.read(bytes,{type:'buffer'});expect(book.SheetNames).toHaveLength(14);expect(book.Workbook!.Sheets!.filter(s=>s.Hidden)).toHaveLength(7);
 const zip=await require('unzipper').Open.file(file);expect(zip.files.filter((f:any)=>/^xl\/pivotTables\/pivotTable\d+\.xml$/.test(f.path))).toHaveLength(5);expect(zip.files.filter((f:any)=>/^xl\/pivotCache\/pivotCacheDefinition\d+\.xml$/.test(f.path))).toHaveLength(2);
 let docs=0,volumes=0,cte=0,rps=0,none=0,changed=0,withoutTrip=0,totals=0;const trips=new Set<string>(),keys=new Set<string>();
 const deadlines={original:[0,0,0,0,0],updated:[0,0,0,0,0]};let preserved=false;
 for await(const line of readLogistics(file,'xlsx')){
  if(line.kind==='schema'){expect(line.layout).toMatchObject({columns:81,recognized:64});expect(line.layout!.missing).toEqual([{column:'BE',label:'Data de Chegada (Rastreador)'}]);expect(line.layout!.extra).toHaveLength(17);}
  if(line.kind==='total')totals++;expect(line.kind).not.toBe('invalid');if(!line.entry)continue;
  const {data:d,source_extra:extra,composite_key:key}=line.entry;docs++;volumes+=Number(d.AI);cte+=d.G==='CT-e'?1:0;rps+=d.G==='RPS'?1:0;keys.add(key);
  if(d.BB)trips.add(String(d.BB));else withoutTrip++;
  if(!d.W&&!d.X)none++;if(d.W&&d.X&&String(d.W).slice(0,10)!==String(d.X).slice(0,10))changed++;
  expect(Object.keys(extra!)).toHaveLength(17);preserved||=Object.values(extra!).some((x:any)=>x.sourceColumn==='BW'&&Object.hasOwn(x,'value'));
  for(const [mode,value] of [['original',d.W],['updated',d.X||d.W]] as const){const due=value?String(value).slice(0,10):null;deadlines[mode][!due?4:due<'2026-11-24'?0:due==='2026-11-24'?1:due==='2026-11-25'?2:3]++;}
 }
 expect({docs,volumes,cte,rps,none,changed,withoutTrip,totals,unique:keys.size,trips:trips.size,preserved}).toEqual({docs:12131,volumes:68435,cte:11724,rps:407,none:92,changed:392,withoutTrip:7861,totals:1,unique:12131,trips:171,preserved:true});
 expect(deadlines).toEqual({original:[1172,270,1201,9396,92],updated:[985,252,1345,9457,92]});
 await mkdir(uploadDirectory,{recursive:true});const source=path.join(uploadDirectory,'benner-'+randomUUID());await copyFile(file,source);
 const batch=await enqueue(actor,{path:source,originalname:path.basename(file)} as any,new Date('2026-11-24T10:00:00Z'),'historical');await processImport(batch.id);
 expect((await batchDetail(actor.branchId,batch.id)).stats).toMatchObject({valid:12131,volumes:68435,totalRows:1,invalid:0,conflicts:0});await publishImport(actor,batch.id);
 expect(await db.$queryRaw`SELECT count(*)::int n,sum((data->>'AI')::int)::int volumes FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid`).toEqual([{n:12131,volumes:68435}]);
 await copyFile(file,source);const repeat=await enqueue(actor,{path:source,originalname:path.basename(file)} as any,new Date('2026-11-24T10:00:00Z'),'historical');expect(repeat.id).toBe(batch.id);
 // The workbook has 19 store rows, including two conflicting rows for the
 // same CNPJ. The logistics sheet can publish independently of that conflict.
 await expect(importCustomers(actor,file,path.basename(file))).rejects.toThrow('CNPJ duplicado');
 expect(await db.$queryRaw`SELECT count(*)::int n FROM ssa_customer_procedures WHERE branch_id=${actor.branchId}::uuid`).toEqual([{n:0}]);
},120000);
