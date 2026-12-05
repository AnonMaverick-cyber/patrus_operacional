import {beforeAll,afterAll,it,expect} from 'vitest';
import * as XLS from '@e965/xlsx';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {inspectUnshipped} from './unshipped';

const headers='Filial Origem|Filial Atual|Status Documento|Número|Serie|Tipo Documento|Data Emissão|Volumes|Peso|Valor Frete|Valor Total|Filial Destino|Municipio Destino|UF Destino|Remetente|Destinatário|Previsão Entrega|Dias Atraso|TPD|Última Ocorrência|Data Baixa Ocorrência|Ultima Transferencia|Rota|Rota Etiqueta|Notas Fiscais|Data de Movimentação|Tomador Serviço'.split('|');
function fixture(change?:(rows:unknown[][])=>void){
  const rows:unknown[][]=[['Consulta de teste'],[...headers]];
  for(let i=0;i<137;i++)rows.push(['ORIG','SSA',i===136?'Aguardando Viagem':'Aguardando Transferência',String(i+1).padStart(5,'0'),'01',i<128?'CT-e':'RPS',45000,i<8?0:i<40?2:1,i===0?910.531:0,i===0?4913.11:0,i===0?113125.21:0,i?'DEST':null,'Cidade','BA','Remetente fictício','Destinatário fictício',i<8?null:45005.5,i<8?null:i<10?1:0,1,i<88?'Mercadoria Embarcada':i<96?'Mercadoria em transferencia':i<103?'Liberar Documento':null,null,i<122?null:i===122?44999:45001,i<13?'A DEFINIR':i<22?null:'Rota teste','Etiqueta','000012',45002.5,'Tomador fictício']);
  const foot:unknown[]=[];foot[2]='137';[161,910.531,4913.11,113125.21].forEach((v,i)=>foot[7+i]=v);foot[17]=2;foot[18]=0;rows.push(foot,['Média de Dias Atrazo: 1']);change?.(rows);
  const w=XLS.utils.book_new();XLS.utils.book_append_sheet(w,XLS.utils.aoa_to_sheet(rows),'Consulta');return XLS.write(w,{type:'buffer',bookType:'xlsx'});
}
it('reconcilia os totais e critérios de referência sem expor registros reais',()=>{
  const {report,rows}=inspectUnshipped(fixture());
  expect(report).toMatchObject({documents:137,footers:2,errors:[],audits:{AUD001:88,AUD002:34,AUD003:8,AUD004:8,AUD005:2,AUD006:13,AUD007:9,AUD008:1,AUD009:137,AUD010:122,AUD011:1},totals:{weight:'910.531',freight_value:'4913.11',total_value:'113125.21',volume_count:'161'}});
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
  await publishUnshipped(actor,batch.id,'SSA integral');await publishUnshipped(actor,batch.id,'SSA integral');
  expect(await readUnshipped(actor,'',1,'AUD001')).toMatchObject({total:88});
  expect(await readUnshipped({...actor,branchId:randomUUID()},'',1,'')).toBeNull();
  expect(await readUnshipped(actor,'',1,'',{document_type:'RPS',volume_count_from:1,origin_branch:'ORIG'})).toMatchObject({total:9});
  const invalid=await stageUnshipped(actor,'invalido.xlsx',fixture(r=>{r.at(-2)![7]=0;}));
  await expect(publishUnshipped(actor,invalid.id,'SSA integral')).rejects.toThrow();
  expect(await readUnshipped(actor,'',1,'')).toMatchObject({id:batch.id,total:137,volumes:'161'});
  await recordUnshippedAction(actor,batch.id,3,'AUD001','Em análise','Verificar documento sintético');
  expect(await unshippedDetail(actor,batch.id,3)).toMatchObject({actions:[{state:'Em análise'}],fields:{Número:'00001'}});
  const changed=await stageUnshipped(actor,'revisao.xlsx',fixture(r=>{r[2][22]='Nova rota';}));
  await expect(publishUnshipped(actor,changed.id,'Recorte parcial')).rejects.toThrow();
  await publishUnshipped(actor,changed.id,'SSA integral');
  expect(await readUnshipped(actor,'',1,'')).toMatchObject({comparison:{changed:1,route_changes:1,current_documents:137,previous_documents:137}});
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
