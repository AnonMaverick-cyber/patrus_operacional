import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as XLS from '@e965/xlsx';

const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('Testes exigem banco local.');
const schema='ssa_workspace_test_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
const {distribution,customers,importCustomers,updateCustomer,productivity,saveProductivityGoals}=await import('./workspaces');
const {appointments}=await import('./care');
let actor:any,other:any,dir:string;
beforeAll(async()=>{
  execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{env:process.env,cwd:process.cwd(),stdio:'pipe'});
  const branch=await db.branch.create({data:{code:'SSA',name:'SSA',city:'Salvador'}});
  const alternate=await db.branch.create({data:{code:'FEC',name:'FEC',city:'Feira de Santana'}});
  actor=await db.user.create({data:{username:'workspace-test',name:'Teste',email:'workspace@example.invalid',branchId:branch.id,role:'ADMIN',passwordHash:'unused'}});
  other={...actor,branchId:alternate.id};
  dir=await mkdtemp(path.join(tmpdir(),'patrus-workspace-'));
},60000);
afterAll(async()=>{
  if(/^ssa_workspace_test_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');
  await db.$disconnect();
  if(dir&&path.basename(dir).startsWith('patrus-workspace-'))await rm(dir,{recursive:true,force:true});
});
async function document(number:string,status:string,volumes:number,delivered=false){
  const data={C:'SSA',E:number,F:'1',G:'CT-e',AD:status,AE:'Salvador - SSA',AI:volumes,AY:'Motorista local',BD:'Outro motorista da transferência',AX:'TST1A23',BA:'Salvador',BB:'DISTRIB-001',N:'Loja de teste',O:'00123456000199',X:'2026-11-25T00:00:00',...(delivered?{Y:'2026-11-24T12:00:00'}:{})};
  await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,${number},${JSON.stringify(data)}::jsonb,now())`;
}
function workbook(filename:string,rows:unknown[][]){
  const book=XLS.utils.book_new();XLS.utils.book_append_sheet(book,XLS.utils.aoa_to_sheet([['CNPJ','OCC','CÓD. SAP','CÓDIGO DA LOJA','NOME DA LOJA'],...rows]),'CNPJ BOTICA');
  const target=path.join(dir,filename);writeFileSync(target,XLS.write(book,{type:'buffer',bookType:'xlsx'}));return target;
}
it('agrega distribuição sem transformar expedição em entrega e mantém pesquisa pelo motorista operacional',async()=>{
  await document('D1','Distribuído',4);await document('D2','Distribuído',3,true);await document('D3','Pendente',100);
  const result=await distribution(actor.branchId,{q:'Motorista local'});
  expect(result.summary).toMatchObject({documents:2,volumes:7,delivered:1,pending:1,drivers:1,vehicles:1});
  expect(result.items[0]).toMatchObject({driver:'Motorista local',documents:2,delivered:1,pending:1});
  expect(result.items[0]).not.toHaveProperty('goodsValue');
  await db.$executeRaw`UPDATE logistics_documents SET data=data||'{"AF":100.15,"AA":5.50,"AB":1.10}'::jsonb WHERE branch_id=${actor.branchId}::uuid`;
  const financial=await distribution(actor.branchId,{q:'Motorista local'},true);
  expect(Number(financial.items[0].goodsValue)).toBe(200.3);
  expect(Number(financial.items[0].freight)).toBe(11);
  expect(Number(financial.items[0].taxes)).toBe(2.2);
  expect((await distribution(other.branchId,{})).total).toBe(0);
});
it('separa retornos atuais, redistribuição agendada e entregas confirmadas',async()=>{
  const statuses=['Aguardando Redistribuição','Aguardando Redistribuição Agendada','Aguardando Distribuição','Em Trânsito','Aguardando Redistribuição'];
  for(const [i,status] of statuses.entries()) await document('RET-'+i,status,3,i===4);
  await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AY}','"Motorista retornos"') WHERE branch_id=${actor.branchId}::uuid AND composite_key LIKE 'RET-%'`;
  const totals=await distribution(actor.branchId,{q:'Motorista retornos'});
  expect(totals.summary).toMatchObject({documents:5,returned:1,scheduledRedistribution:1,waiting:1,inTransit:1,pending:4,delivered:1});
  expect(totals.items.find(row=>row.status==='Aguardando Redistribuição')).toMatchObject({returned:1,documents:2});
  await db.$executeRaw`DELETE FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND composite_key LIKE 'RET-%'`;
});
it('vincula confirmação ao conteúdo conferido e preserva CNPJ e classificações literais',async()=>{
  const file=workbook('lojas.xlsx',[['00123456000199','Ñ É AG','0001','0002','Loja de teste']]);
  const preview=await importCustomers(actor,file,'lojas.xlsx');
  expect(preview.rows[0]).toMatchObject({cnpj:'00123456000199',classification:'Ñ É AG',sap:'0001',store:'0002'});
  expect((await customers(actor.branchId)).total).toBe(0);
  await expect(importCustomers(actor,file,'lojas.xlsx',true,'0'.repeat(64))).rejects.toThrow('nova prévia');
  await importCustomers(actor,file,'lojas.xlsx',true,preview.previewHash);
  const result=await customers(actor.branchId);
  expect(result.total).toBe(1);expect(result.documents[0]).toMatchObject({documents:2,volumes:104});
  await expect(importCustomers({...actor,role:'OPERATOR'},file,'lojas.xlsx')).rejects.toThrow();
});
it('edita procedimentos sem alterar OCC original e rejeita atualização antiga ou de outra filial',async()=>{
  const store=(await customers(actor.branchId)).stores[0];
  const payload={procedure:'Conferir janela com responsável.',schedulingRequired:true,revision:store.revision};
  await expect(updateCustomer(other,store.id,payload)).rejects.toThrow();
  await updateCustomer(actor,store.id,payload);
  expect((await customers(actor.branchId)).documents[0].scheduling).toBe(2);
  await expect(updateCustomer(actor,store.id,payload)).rejects.toThrow('atualizada');
  const file=path.join(dir,'lojas.xlsx'),preview=await importCustomers(actor,file,'lojas.xlsx');
  await importCustomers(actor,file,'lojas.xlsx',true,preview.previewHash);
  expect((await customers(actor.branchId)).stores[0]).toMatchObject({classification:'Ñ É AG',procedure:payload.procedure,schedulingRequired:true});
});
it('rejeita duplicidades e CNPJ com caracteres inválidos antes de gravar',async()=>{
  const duplicate=workbook('duplicado.xlsx',[['00123456000199','inserir','','','Loja A'],['00123456000199','inserir','','','Loja B']]);
  await expect(importCustomers(actor,duplicate,'duplicado.xlsx')).rejects.toThrow('duplicado');
  const invalid=workbook('invalido.xlsx',[['abc123','inserir','','','Loja']]);
  await expect(importCustomers(actor,invalid,'invalido.xlsx')).rejects.toThrow('CNPJ');
  expect((await customers(actor.branchId)).total).toBe(1);
});
it('calcula produtividade por eventos físicos, desconta pausas e compara a data anterior',async()=>{
  await db.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,confirmed,driver,tractor,trailers,arrived_at,started_at,finished_at,released_at,pause_seconds)
    VALUES(${actor.branchId}::uuid,'PROD-24','released',120,1,120,'Teste','AAA1A23','','2026-11-24T10:30:00Z','2026-11-24T11:00:00Z','2026-11-24T13:00:00Z','2026-11-24T13:30:00Z',3600),
    (${actor.branchId}::uuid,'PROD-23','released',60,1,60,'Teste','AAA1A23','','2026-11-23T09:30:00Z','2026-11-23T10:00:00Z','2026-11-23T11:00:00Z','2026-11-23T11:30:00Z',0)`;
  const result=await productivity(actor.branchId,{day:'2026-11-24'});
  expect(result.current).toMatchObject({completed:1,volumes:120,volumesPerHour:120,unloadMinutes:60,yardMinutes:30,released:1});
  expect(result.previous).toMatchObject({completed:1,volumes:60,volumesPerHour:60});
  expect(result.shifts[0]).toMatchObject({shift:'06h–12h',completed:1,volumes:120});
  expect((await productivity(other.branchId,{day:'2026-11-24'})).current.completed).toBe(0);
});
it('não inventa metas, permite cadastro administrativo por filial e rejeita metas duplicadas',async()=>{
  expect((await productivity(actor.branchId,{day:'2026-11-24'})).goals).toEqual([]);
  const goals=[{metric:'volumesPerHour',target:150,direction:'atLeast'}];
  await expect(saveProductivityGoals({...actor,role:'VIEWER'},goals)).rejects.toThrow();
  await saveProductivityGoals(actor,goals);
  expect((await productivity(actor.branchId,{day:'2026-11-24'})).goals).toEqual(goals);
  expect((await productivity(other.branchId,{day:'2026-11-24'})).goals).toEqual([]);
  await expect(saveProductivityGoals(actor,[...goals,...goals])).rejects.toThrow();
});
it('pagina todos os agendamentos no intervalo e avalia risco além dos primeiros cem',async()=>{
  const [document]=await db.$queryRaw<any[]>`SELECT id FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND composite_key='D1'`;
  await db.$executeRaw`INSERT INTO ssa_manifest(branch_id,trip,document_id,expected) VALUES(${actor.branchId}::uuid,'PROD-24',${document.id}::uuid,4)`;
  await db.$executeRaw`WITH inserted AS (
    INSERT INTO ssa_appointments(branch_id,status,window_start,window_end,protocol,user_id)
    SELECT ${actor.branchId}::uuid,'confirmed','2026-11-24T14:00:00Z'::timestamptz,'2026-11-24T15:00:00Z'::timestamptz,n::text,${actor.id}::uuid FROM generate_series(1,125) n RETURNING id)
    INSERT INTO ssa_appointment_documents(appointment_id,document_id) SELECT id,${document.id}::uuid FROM inserted`;
  const first=await appointments(actor,{day:'2026-11-24',documentId:document.id});
  const second=await appointments(actor,{day:'2026-11-24',page:2});
  expect(first).toMatchObject({total:125,pageSize:100});expect(first.rows).toHaveLength(100);expect(second.rows).toHaveLength(25);
  expect(new Set([...first.rows,...second.rows].map(r=>r.id)).size).toBe(125);
  const risky=await appointments(actor,{riskOnly:'true',day:'2026-11-24',page:2});
  expect(risky.total).toBe(125);expect(risky.rows).toHaveLength(25);expect(risky.rows.every(r=>r.risk===true)).toBe(true);
  expect((await appointments(other,{day:'2026-11-24'})).total).toBe(0);
  expect((await appointments(actor,{day:'2026-11-23'})).total).toBe(0);
  await expect(appointments(actor,{from:'2026-11-24T00:00:00Z',to:'2026-11-23T00:00:00Z'})).rejects.toThrow('Intervalo');
});
it.skipIf(!process.env.SSA_AGENDA_REFERENCE)('confere os seis campos da referência e reimporta sem duplicar estabelecimentos',async()=>{
  const file=process.env.SSA_AGENDA_REFERENCE!;
  const preview=await importCustomers(actor,file,'referencia.xlsm');
  expect(preview.count).toBe(195);expect(preview.occurrenceRows).toBe(144);
  expect(preview.catalog?.cargo).toBe(233);expect(preview.catalog?.warnings).toHaveLength(2);
  await importCustomers(actor,file,'referencia.xlsm',true,preview.previewHash);
  await importCustomers(actor,file,'referencia.xlsm',true,preview.previewHash);
  const [result]=await db.$queryRaw<{documents:number;complete:number}[]>`SELECT count(*)::int documents,count(*) FILTER(WHERE agenda_source ?& ARRAY['cnpj','name','address','contact','requirement','channel'])::int complete FROM ssa_customer_procedures WHERE branch_id=${actor.branchId}::uuid AND agenda_source IS NOT NULL`;
  expect(result).toEqual({documents:195,complete:195});
  const {occurrenceSource}=await import('./occurrence-source');
  expect(await occurrenceSource(actor.branchId,{state:'closed'})).toMatchObject({total:144});
  expect(await occurrenceSource(other.branchId,{})).toMatchObject({total:0});
  expect(await occurrenceSource(actor.branchId,{state:'open'})).toMatchObject({total:0});
  const [reference]=await db.$queryRaw<{data:Record<string,string>}[]>`SELECT data FROM ssa_occurrence_source_rows WHERE data->>'Numero NF' IS NOT NULL LIMIT 1`;
  const candidate={E:String(reference.data['Número']),G:'CT-e',C:reference.data['Filial de Emissão'],AJ:String(reference.data['Numero NF'])};
  const insert=(key:string)=>db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,${key},${JSON.stringify(candidate)}::jsonb,now()) RETURNING id`;
  const [target]=await insert('ocorrencia-serie-1');
  const {documentOccurrenceSource}=await import('./occurrence-source');
  expect((await documentOccurrenceSource(actor.branchId,target.id)).length).toBeGreaterThan(0);
  await insert('ocorrencia-serie-2');
  expect(await documentOccurrenceSource(actor.branchId,target.id)).toEqual([]);
});

it('cruza região, múltiplas filiais atuais e vencimento entre matriz e lista',async()=>{
  const {warehouse}=await import('./workspaces');
  const {documents}=await import('./queries');
  const {bahiaDay}=await import('./deadlines');
  for(const [i,branch,region] of [[1,'Norte','Litoral'],[2,'Sul','Litoral'],[3,'Oeste','Litoral'],[4,'Sul','Interior']] as const){
    await document('REG-'+i,'Pendente',i);
    await db.$executeRaw`UPDATE logistics_documents SET data=data||${JSON.stringify({AE:branch,BA:region,X:bahiaDay()})}::jsonb WHERE branch_id=${actor.branchId}::uuid AND composite_key=${'REG-'+i}`;
  }
  const scope={filter:'open',serviceRegion:'Litoral',currentBranches:JSON.stringify(['Norte','Sul']),warehouseDeadline:'d0'};
  const board=await warehouse(actor.branchId,{...scope,regional:'1'});
  expect(board.rows.map((r:any)=>r.branch).sort()).toEqual(['Norte','Sul']);
  expect(board.rows.every((r:any)=>r.d0===1)).toBe(true);
  const list=await documents(actor.branchId,scope);
  expect(list.totals).toMatchObject({total:2,volumes:3});
  expect((await documents(other.branchId,scope)).total).toBe(0);
  await expect(documents(actor.branchId,{currentBranches:'{'})).rejects.toThrow('filiais');
});
