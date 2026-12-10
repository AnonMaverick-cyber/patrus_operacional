import {beforeAll,afterAll,it,expect} from 'vitest';
import * as XLS from '@e965/xlsx';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {inspectUnshipped} from './unshipped';
import {type Actor} from '../access';

const headers='Filial Origem|Filial Atual|Status Documento|Número|Serie|Tipo Documento|Data Emissão|Volumes|Peso|Valor Frete|Valor Total|Filial Destino|Municipio Destino|UF Destino|Remetente|Destinatário|Previsão Entrega|Dias Atraso|TPD|Última Ocorrência|Data Baixa Ocorrência|Ultima Transferencia|Rota|Rota Etiqueta|Notas Fiscais|Data de Movimentação|Tomador Serviço'.split('|');
function fixture(change?:(rows:unknown[][])=>void){
  const rows:unknown[][]=[['Consulta de teste'],[...headers]];
  for(let i=0;i<137;i++)rows.push(['ORIG','SSA',i===136?'Aguardando Viagem':'Aguardando Transferência',String(i+1).padStart(5,'0'),'01',i<128?'CT-e':'RPS',45000,i<8?0:i<40?2:1,i===0?910.531:0,i===0?4913.11:0,i===0?113125.21:0,i?'DEST':null,'Cidade','BA','Remetente fictício','Destinatário fictício',i<8?null:45005.5,i<8?null:i<10?1:0,1,i<88?'Mercadoria Embarcada':i<96?'Mercadoria em transferencia':i<103?'Liberar Documento':null,null,i<122?null:i===122?44999:45001,i<13?'A DEFINIR':i<22?null:'Rota teste','Etiqueta','000012',45002.5,'Tomador fictício']);
  const foot:unknown[]=[];foot[2]='137';[161,910.531,4913.11,113125.21].forEach((v,i)=>foot[7+i]=v);foot[17]=2;foot[18]=0;rows.push(foot,['Média de Dias Atrazo: 1']);change?.(rows);
  const w=XLS.utils.book_new();XLS.utils.book_append_sheet(w,XLS.utils.aoa_to_sheet(rows),'Consulta');return XLS.write(w,{type:'buffer',bookType:'xlsx'});
}
it('reconcilia os totais e critérios de referência sem expor registros reais',()=>{
  const {report,rows}=inspectUnshipped(fixture());
  expect(report).toMatchObject({documents:137,footers:2,errors:[],audits:{AUD002:34,AUD003:8,AUD004:8,AUD005:2,AUD006:13,AUD007:9,AUD008:1,AUD009:137,AUD010:122,AUD011:1},totals:{weight:'910.531',freight_value:'4913.11',total_value:'113125.21',volume_count:'161'}});
  expect(rows[0].rules).not.toContain('AUD001');
  expect(rows[0].values).toMatchObject({document_number:'00001',document_series:'01',source_delay_days:null,last_movement_at:'2023-03-17T12:00:00.000'});
});
it('preserva colunas novas e identifica duplicidades, campos ausentes e erros no rodapé',()=>{
  const {rows,report}=inspectUnshipped(fixture(r=>{r[1][27]='Nova coluna';r[2][27]='Teste';r[3][3]=r[2][3];r[1][24]='Campo desconhecido';r.at(-2)![7]=10;}));
  expect(rows[0].raw['Nova coluna']).toBe('Teste');expect(report.missing).toContain('invoice_numbers');expect(report.errors.join(' ')).toMatch(/duplicada.*volume_count/);
});
const url=new URL(process.env.DATABASE_URL!);
if(!process.env.PATRUS_TEST_ROOT||!['localhost','127.0.0.1'].includes(url.hostname))throw Error('Use o executor de testes isolado.');
url.searchParams.set('schema','unshipped_'+randomUUID().replaceAll('-',''));process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
const {stageUnshipped,publishUnshipped,readUnshipped,recordUnshippedAction,unshippedDetail}=await import('./unshipped-service');
const actor={id:randomUUID(),branchId:randomUUID(),name:'Teste',email:'teste@example.invalid',role:'ADMIN',permissions:{},mustChangePassword:false};
beforeAll(()=>execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{stdio:'pipe'}),60000);
afterAll(()=>db.$disconnect());
it('publica uma vez, mantém a base válida e isola filiais',async()=>{
  const buffer=fixture(),batch=await stageUnshipped(actor,'sintetico.xlsx',buffer);
  expect((await stageUnshipped(actor,'copia.xlsx',buffer)).id).toBe(batch.id);
  expect(await readUnshipped(actor,'',1,'')).toBeNull();
  await publishUnshipped(actor,batch.id);await publishUnshipped(actor,batch.id);
  const queue=await readUnshipped(actor,'',1,'',{scope:'outbound'});
  expect(queue).toMatchObject({total:136,priorities:{documents:136}});
  expect(queue?.groups).toContainEqual(expect.objectContaining({dimension:'service_customer',label:'Tomador fictício',documents:136}));
  const restricted=await readUnshipped({...actor,role:'VIEWER'},'',1,'',{scope:'outbound'});
  expect(restricted?.groups.some(row=>['service_customer','sender_name','recipient_name'].includes(row.dimension))).toBe(false);
  for(const field of ['sender_name','recipient_name','invoice_numbers','total_value']){
    expect(restricted?.items[0].data).not.toHaveProperty(field);
  }
  expect(restricted).not.toHaveProperty('cargo_value');
  expect(await readUnshipped({...actor,role:'VIEWER'},'000012',1,'')).toMatchObject({total:0});
  const fiscalSearch=await readUnshipped(actor,'000012',1,'');
  expect(fiscalSearch).toMatchObject({total:137,volumes:'161',cargo_value:'113125.21'});
  expect(fiscalSearch?.items[0].data).toMatchObject({
    invoice_numbers:'000012',recipient_name:'Destinatário fictício',total_value:'113125.21',
  });
  const senderGroup=await readUnshipped(actor,'',1,'',{clientDimension:'sender_name',clientLabel:'Remetente fictício'});
  expect(senderGroup).toMatchObject({total:137});
  expect(senderGroup?.items[0].data.sender_name).toBe('Remetente fictício');
  await expect(readUnshipped({...actor,role:'VIEWER'},'',1,'',{clientDimension:'sender_name',clientLabel:'Remetente fictício'})).rejects.toThrow();
  expect(await readUnshipped({...actor,role:'VIEWER'},'',1,'',{clientDimension:'document_type',clientLabel:'RPS'})).toMatchObject({total:9});

  expect(await readUnshipped(actor,'',1,'AUD001')).toMatchObject({total:0,priorities:{documents:137,volumes:'161',no_destination:1,no_deadline:8,delayed:2,stale:137}});
  expect(await readUnshipped({...actor,branchId:randomUUID()},'',1,'')).toBeNull();
  expect(await readUnshipped(actor,'',1,'',{document_type:'RPS',volume_count_from:1,origin_branch:'ORIG'})).toMatchObject({total:9,priorities:{documents:9,volumes:'9',no_destination:0,no_deadline:0,delayed:0,stale:9}});
  expect(await readUnshipped(actor,'00009',1,'AUD004')).toMatchObject({total:0,volumes:null,priorities:{documents:1,no_destination:0,no_deadline:0,delayed:1}});
  const invalid=await stageUnshipped(actor,'invalido.xlsx',fixture(r=>{r.at(-2)![7]=0;}));
  await expect(publishUnshipped(actor,invalid.id)).rejects.toThrow();
  expect(await readUnshipped(actor,'',1,'')).toMatchObject({id:batch.id,total:137,volumes:'161'});
  await recordUnshippedAction(actor,batch.id,3,'AUD003','Em análise','Verificar documento sintético');
  expect(await unshippedDetail(actor,batch.id,3)).toMatchObject({actions:[{state:'Em análise'}],fields:{Número:'00001'}});
  await recordUnshippedAction(actor,batch.id,3,'DOCUMENT','Em análise','Verificar na doca');
  const changed=await stageUnshipped(actor,'revisao.xlsx',fixture(r=>{r[2][22]='Nova rota';}));
  await publishUnshipped(actor,changed.id);
  expect(await readUnshipped(actor,'',1,'')).toMatchObject({comparison:{changed:1,route_changes:1,current_documents:137,previous_documents:137}});
  expect((await readUnshipped(actor,'00001',1,''))?.items[0].treatment).toMatchObject({state:'Em análise',assignee:actor.name,note:'Verificar na doca'});
  const observations=(await unshippedDetail(actor,changed.id,3)).observations;
  expect(observations).toHaveLength(2);
  expect(observations[0].changes).toContainEqual({field:'Rota',before:'A DEFINIR',after:'Nova rota'});
  expect((await unshippedDetail({...actor,role:'VIEWER'},changed.id,3)).fields).not.toHaveProperty('Valor Frete');
});it('conserva zeros de máscara, calendário 1904 e horas numéricas ocultas',()=>{
  const book=XLS.read(fixture(),{type:'buffer'});
  book.Workbook ||= {};book.Workbook.WBProps ||= {};book.Workbook.WBProps.date1904=true;
  const sheet=book.Sheets.Consulta;sheet.D3={v:1,t:'n',z:'00000'};sheet.G3={v:1.75,t:'n',z:'dd/mm/yyyy'};
  const result=inspectUnshipped(XLS.write(book,{type:'buffer',bookType:'xlsx'}));
  expect(result.rows[0].values.document_number).toBe('00001');expect(result.rows[0].values.issued_at).toBe('1904-01-02T18:00:00.000');
});
it('rejeita base vazia e concilia uma coluna renomeada somente com alias conhecido',()=>{
  expect(inspectUnshipped(fixture(r=>r.splice(2,137))).report.errors).toContain('Consulta sem documentos.');
  const renamed=fixture(r=>{r[1][3]='Código de origem';});
  expect(inspectUnshipped(renamed).report.errors.length).toBeGreaterThan(0);
  expect(inspectUnshipped(renamed,{'Código de origem':'Número'}).report.errors).toEqual([]);
});
it('ignora cabeçalhos repetidos e subtotais sem criar documentos',()=>{
  const data=inspectUnshipped(fixture(rows=>rows.splice(15,0,[...headers],['Subtotal'])));
  expect(data.report).toMatchObject({documents:137,errors:[],footers:3});
});
it('concilia a identidade completa, preserva a busca física e acompanha ausência e reincidência',async()=>{
  const {unshippedCases}=await import('./unshipped-cases');
  const branch=await db.branch.create({data:{code:'ORIG',name:'Origem Teste',city:'Teste'}});
  const op:Actor={...actor,branchId:branch.id};
  const run=await stageUnshipped(op,'inicial.xlsx',fixture());
  await publishUnshipped(op,run.id);
  const cases=(tab:string,filters:Record<string,string>={})=>unshippedCases(op,tab,1,filters);
  const fiscalCases=await cases('overview',{invoice:'000012',recipient:'Destinatário fictício',type:'RPS'});
  expect(fiscalCases).toMatchObject({total:9,volumes:'9',cargo_value:'0'});
  expect(fiscalCases.items[0]).toMatchObject({
    number:'00129',invoice_numbers:'000012',recipient_name:'Destinatário fictício',cargo_value:'0',
  });
  expect((await unshippedDetail(op,run.id,11)).reconciliation).toBe('Aguardando atualização da base operacional');
  const add=async(key:string,origin:string,series:string,historical=false)=>{
    const data={C:origin,E:'00009',F:series,G:'CTE',AD:'Outro status',BL:'usuario-teste',AW:'V1',BB:'V2',AY:'Condutor A',BD:'Condutor B'};
    await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at,historical_only) VALUES(${op.branchId}::uuid,${key},${JSON.stringify(data)}::jsonb,now(),${historical})`;
  };
  await add('outra origem','OUTRA','01');await add('outra série','ORIG','02');
  expect((await unshippedDetail(op,run.id,11)).reconciliation).toBe('Documento não encontrado');
  await add('correto','Origem Teste - ORIG','01',true);
  expect(await unshippedDetail(op,run.id,11)).toMatchObject({reconciliation:'Correspondência histórica',related:{trip_number:'V1',trip:'V2'}});
  await db.$executeRaw`UPDATE logistics_documents SET historical_only=false WHERE branch_id=${op.branchId}::uuid AND composite_key='correto'`;
  const detail=await unshippedDetail(op,run.id,11);
  expect(detail.reconciliation).toBe('Correspondência encontrada');
  expect(detail.differences).toContainEqual({label:'Status',left:'Aguardando Transferência',right:'Outro status'});
  expect(detail.sourceFields.filter(f=>['AY','BD'].includes(f.column)).map(f=>f.value)).toEqual(['Condutor A','Condutor B']);
  expect(detail.actions).toEqual([]);expect(detail.rules).not.toContain('AUD001');
  expect((await cases('audit',{modified:'usuario-teste'})).total).toBe(1);
  expect((await cases('location',{document:'00009'})).items[0]).toMatchObject({physical_state:null,state:null});
  await expect(recordUnshippedAction(op,run.id,11,'DOCUMENT','Resolvida','Conclusão')).rejects.toThrow();
  const physical={location:'Doca de teste',located:1,evidence:'Conferência de teste',scans:'0000001'};
  await recordUnshippedAction(op,run.id,11,'DOCUMENT','Localizada parcialmente','Busca',physical);
  await expect(recordUnshippedAction(op,run.id,11,'DOCUMENT','Localizada','Busca',physical)).rejects.toThrow();
  const user=await db.user.create({data:{name:'Operador sintético',username:'historico-teste',email:'hist@example.invalid',passwordHash:'teste',branchId:branch.id}});
  const batchId=randomUUID();
  await db.$executeRaw`INSERT INTO data_import_batches(id,branch_id,actor_id,filename,extension,file_hash,mode,reference_at,status) VALUES(${batchId}::uuid,${branch.id}::uuid,${user.id}::uuid,'teste.xlsx','xlsx','hash','historical',now(),'PUBLISHED')`;
  const payload=JSON.stringify({data:{C:'ORIG',E:'00007',F:'01',G:'CT-e',BB:'HIST'},extra:{}});
  await db.$executeRaw`INSERT INTO ssa_content(digest,payload) VALUES(ssa_digest(${payload}::jsonb),${payload}::jsonb)`;
  await db.$executeRaw`INSERT INTO logistics_document_observations(document_id,batch_id,reference_at,composite_key,state_digest) SELECT id,${batchId}::uuid,now(),'anterior',ssa_digest(${payload}::jsonb) FROM logistics_documents WHERE branch_id=${branch.id}::uuid AND composite_key='correto'`;
  expect(await unshippedDetail(op,run.id,9)).toMatchObject({reconciliation:'Correspondência histórica',related:{trip:'HIST'}});
  const {bulkUnshippedActions}=await import('./unshipped-service');
  await expect(bulkUnshippedActions(op,run.id,[3,999],'Em investigação','Lote inválido')).rejects.toThrow();
  expect((await unshippedDetail(op,run.id,3)).actions).toHaveLength(0);
  await bulkUnshippedActions(op,run.id,[3,4],'Em investigação','Lote teste');
  expect((await unshippedDetail(op,run.id,3)).actions).toHaveLength(1);
  await bulkUnshippedActions(op,run.id,[5],'Em investigação','Encaminhamento em lote',user.id);
  expect((await unshippedDetail(op,run.id,5)).actions[0]).toMatchObject({assignee:op.name,context:{delegateId:user.id,delegateName:user.name}});
  expect(await db.auditLog.count({where:{branchId:op.branchId,module:'unshipped-treatment'}})).toBe(4);
  await add('ambígua','ORIG','01');
  expect(await unshippedDetail(op,run.id,11)).toMatchObject({reconciliation:'Correspondência ambígua',related:null});
  const reduced=await stageUnshipped(op,'menos.xlsx',fixture(rows=>{rows.splice(10,1);rows.at(-2)![2]='136';rows.at(-2)![7]=159;rows.at(-2)![17]=1;}));
  await publishUnshipped(op,reduced.id);
  expect((await cases('history',{metric:'absent'})).items[0]).toMatchObject({number:'00009',present:false,physical_state:'Localizada parcialmente'});
  await recordUnshippedAction(op,run.id,11,'DOCUMENT','Em investigação','Consulta ausente');
  const next=await stageUnshipped(op,'retorno.xlsx',fixture(rows=>{rows[10][22]='Rota B';}));
  await publishUnshipped(op,next.id);
  expect((await cases('history',{metric:'recurrent'})).items[0]).toMatchObject({number:'00009',present:true,state:'Em investigação',physical_state:'Localizada parcialmente',located:'1'});
  const latest=await unshippedDetail(op,next.id,11);
  expect(latest.actions).toHaveLength(2);expect(latest.rules).not.toContain('AUD001');
  expect(latest.actions[1]).toMatchObject({assignee:op.name,context:{expected:2,missing:1}});
});

it('prioriza emissão antiga antes da paginação, do remetente e da prioridade manual',async()=>{
  const op={...actor,branchId:randomUUID()};
  const batch=await stageUnshipped(op,'antiguidade.xlsx',fixture(rows=>{
    rows[138][6]=44000; rows[137][6]=44001; rows[136][6]=null; rows[135][6]=80000;
  }));
  await publishUnshipped(op,batch.id);
  const first=await readUnshipped(op,'',1,'');
  expect(first.items.slice(0,2).map(r=>r.data.document_number)).toEqual(['00137','00136']);
  expect(first.items[0].emission_days).toBeGreaterThan(first.items[1].emission_days);
  const grouped=await readUnshipped(op,'',1,'',{clientDimension:'sender_name',clientLabel:'Remetente fictício'});
  expect(grouped.items[0].data.document_number).toBe('00137');
  const last=await readUnshipped(op,'',5,'');
  expect(last.items.at(-1)).toMatchObject({data:{document_number:'00135'},emission_days:null});
  expect(last.items.at(-2).emission_days).toBeLessThan(0);
  const {unshippedCases}=await import('./unshipped-cases');
  const cases=await unshippedCases(op,'treatments',1,{});
  expect(cases.items.slice(0,2).map(r=>r.number)).toEqual(['00137','00136']);
  expect(cases.items[0].emission_days).toBe(first.items[0].emission_days);
});
