import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type {Response} from 'express';
import {ensure} from '../validation';
import {trips} from './queries';
import {checkedDay} from './deadlines';
import {dateOffset,finalTransferDistance,measureKey} from './tower-domain';
const labels:Record<string,string>={trip:'Viagem',priority:'Prioridade',status:'Status',line:'Linha de viagem',tractor:'Cavalo',driver:'Motorista',trailer1:'Carreta 1',trailer2:'Carreta 2',docs:'Documentos',cte:'CT-es',rps:'RPS',volumes:'Volumes',weight:'Peso (kg)',distanceKm:'Km Fim · SSA',location:'Localização',nextStop:'Próxima parada',eta:'Previsão de chegada',observedAt:'Última posição GPS',arrivedAt:'Chegada efetiva',dock:'Doca',waitMinutes:'Tempo no pátio (min)',progress:'Progresso físico (%)',before:'Antes do período',after:'Após o período',none:'Sem prazo',totalGeneral:'Total Geral'};
const numeric=new Set(['docs','cte','rps','volumes','weight','before','after','none','totalGeneral']);
const timestamp=(value:any)=>value?new Date(value).toLocaleString('pt-BR',{timeZone:'America/Bahia'}):'';
labels.origin='Filial de origem';
labels.destination='Filial de destino';
const dateGroup=/^(past:)?(week:\d{4}-\d{2}-\d{2}|month:\d{4}-\d{2})$/;
const dayKey=/^\d{4}-\d{2}-\d{2}$/;
const isDeadline=(key:string)=>dayKey.test(key)||dateGroup.test(key)||['overdue','before','after','none'].includes(key);
export async function towerExportData(branch:string,q:any){
 const result=await trips(branch,{...q,page:1,pageSize:200},true);
 const all:Record<string,string>={...labels,before:result.window.from===result.day?'Vencidos':labels.before,...Object.fromEntries(result.window.dates.map(d=>[d.key,(d.offset===1?'Amanhã · ':d.offset===0?'Hoje · ':'')+d.label]))};
 const defaults=['trip','status','priority','line','tractor','driver','trailer1','trailer2','volumes','distanceKm','location','eta','docs','cte','rps','before',...result.window.dates.map(d=>d.key),'after','none','totalGeneral'];
 let requested:any=defaults,widths:Record<string,number>={};
 try{if(q.columns)requested=typeof q.columns==='string'?JSON.parse(q.columns):q.columns;if(q.widths)widths=typeof q.widths==='string'?JSON.parse(q.widths):q.widths;}catch{ensure(false,'Configuração da exportação inválida.');}
 ensure(Array.isArray(requested)&&requested.length<=512&&requested.every(k=>typeof k==='string'&&(Object.hasOwn(all,k)||['actions','overdue'].includes(k)||dayKey.test(k)||dateGroup.test(k))),'Colunas da exportação inválidas.');
 ensure(widths&&typeof widths==='object'&&!Array.isArray(widths)&&Object.keys(widths).length<=512&&Object.values(widths).every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=70&&n<=600),'Larguras da exportação inválidas.');
 const keys=[...new Set(requested as string[])].filter(k=>k!=='actions');ensure(keys.length>0,'Selecione ao menos uma coluna para exportar.');
 const selected=new Set<string>(String(q.matrixDates||'').split(',').filter(Boolean));
 ensure(selected.size<=366,'Datas da exportação inválidas.');
 const field=measureKey(result.unit),tomorrow=dateOffset(result.day,1);
 const ranges=new Map<string,[string,string]>();
 all.overdue='Vencidos';
 for(const key of keys){
  if(dayKey.test(key)){
   checkedDay(key);
   all[key]||=(key===result.day?'Hoje · ':key===tomorrow?'Amanhã · ':'')+key.split('-').reverse().join('/');
  }else if(dateGroup.test(key)){
   const column=key.replace(/^past:/,''),weekly=column.startsWith('week:'),start=checkedDay(weekly?column.slice(5):column.slice(6)+'-01');
   const end=weekly?dateOffset(start,6):new Date(Date.UTC(+start.slice(0,4),+start.slice(5,7),0)).toISOString().slice(0,10);
   ranges.set(key,[start,end]);
   all[key]=weekly?'Semana de '+start.split('-').reverse().join('/'):start.slice(0,7).split('-').reverse().join('/');
  }
 }
 const read=(row:any,key:string)=>{
  if(key==='overdue')return Object.entries(row.byDate).reduce((n,[day,v]:[string,any])=>day<result.day?n+Number(v[field]||0):n,0);
  if(dayKey.test(key))return row.byDate[key]?.[field]||0;
  const range=ranges.get(key);
  if(range)return Object.entries(row.byDate).reduce((n,[day,v]:[string,any])=>{
   if(day<range[0]||day>range[1]||day===result.day||day===tomorrow)return n;
   if(q.deadlinePreset==='all'&&q.matrixSplitPast==='true'&&((day<result.day)!==key.startsWith('past:')))return n;
   if(selected.size?!selected.has(day):q.deadlinePreset!=='all'&&(day<result.window.from||day>result.window.to))return n;
   if(q.matrixWeekends==='false'&&[0,6].includes(new Date(day+'T12:00:00Z').getUTCDay()))return n;
   return n+Number(v[field]||0);
  },0);
  return row.matrix[key]??row[key]??null;
 };
 const columns=keys.map(key=>({key,label:all[key],width:widths[key]?Math.round(widths[key]/7):key==='status'||key==='location'?30:18,numeric:numeric.has(key)||key==='overdue'||dayKey.test(key)||ranges.has(key)}));
 const rows=result.items.map(row=>Object.fromEntries(columns.map(c=>{
  let value=read(row,c.key);
  if(c.key==='distanceKm')value=finalTransferDistance(row);
  if(c.key==='eta')value=row.etaScope==='destination'?timestamp(row.eta):row.eta?'Parada: '+timestamp(row.eta):'';
  if(['observedAt','arrivedAt'].includes(c.key))value=timestamp(row[c.key]);
  return [c.key,value];
 })));
 const matrixTotals=Object.fromEntries(columns.filter(c=>c.numeric).map(c=>[c.key,read(result.totals,c.key)]));
 return {result,columns,rows,matrixTotals};
}
export async function exportTower(branch:string,q:any,res:Response){
 const {result,columns,rows,matrixTotals}=await towerExportData(branch,q),format=q.format||'xlsx';
 ensure(['csv','xlsx','pdf'].includes(format),'Formato de exportação inválido.');
 res.type(format==='csv'?'text/csv; charset=utf-8':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('relacao-operacional-ssa-'+result.day+'.'+format);
 const totals={...result.totals,...result.totals.matrix,...matrixTotals};
 const isTotalColumn=(column:typeof columns[number])=>column.numeric||['tractor','trailer1','trailer2'].includes(column.key);
 const labelIndex=columns.findIndex(column=>!isTotalColumn(column));
 const totalValues=columns.map((column,index)=>index===labelIndex?'Total geral da consulta':isTotalColumn(column)?totals[column.key]??0:'');
 if(format==='xlsx'){
  const workbook=new ExcelJS.stream.xlsx.WorkbookWriter({stream:res,useStyles:true}),sheet=workbook.addWorksheet('Relação Operacional',{views:[{state:'frozen',xSplit:Math.min(3,columns.length),ySplit:2}]});
  sheet.columns=columns.map(c=>({key:c.key,width:c.width}));
  const group=sheet.addRow([]);
  for(let start=0;start<columns.length;start++){
   if(!isDeadline(columns[start].key))continue;
   let end=start;
   while(end+1<columns.length&&isDeadline(columns[end+1].key))end++;
   if(end>start)sheet.mergeCells(1,start+1,1,end+1);
   group.getCell(start+1).value='Prazos';
   group.getCell(start+1).alignment={horizontal:'center'};
   start=end;
  }
  group.font={bold:true};group.commit();
  const deadlineStyle=(row:ExcelJS.Row)=>{columns.forEach((c,i)=>{const date=result.window.dates.find(d=>d.key===c.key),cell=row.getCell(i+1);const color=date?.offset===1?'FFFFE2E5':date?.offset===0?'FFFFEFEF':date?.offset===2?'FFFFE7CE':date?.offset===3?'FFFFF3BA':date&&date.offset<0?'FF801A2B':null;if(color){cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};cell.font={bold:true,color:{argb:date!.offset<0?'FFFFFFFF':date!.offset<=1?'FF960018':'FF663C04'}};}});};
  const header=sheet.addRow(columns.map(c=>c.label));header.font={bold:true};header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8EDF3'}};deadlineStyle(header);header.commit();
  for(let index=0;index<rows.length;index++){
   const excelRow=sheet.addRow(rows[index]),source=result.items[index];
   for(let i=0;i<columns.length;i++){
    const c=columns[i],cell=excelRow.getCell(i+1);if(c.numeric)cell.alignment={horizontal:'right'};
    if(c.key==='status'){cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+source.statusColor.replace('#','')}};cell.font={color:{argb:['#CA8A04','#EA580C','#0284C7','#0D9488','#16A34A'].includes(source.statusColor)?'FF0F172A':'FFFFFFFF'},bold:true};}
    const date=result.window.dates.find(d=>d.key===c.key);
    const color=c.key==='before'&&result.window.from<=result.day||date&&date.offset<0?'FFFFE4E6':date?.offset===0?'FFFFEDD5':date?.offset===1?'FFFEF3C7':null;
    if(color)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};
   }deadlineStyle(excelRow);excelRow.commit();
  }
  if(labelIndex<0)sheet.addRow(['Total geral da consulta']).commit();
  const total=sheet.addRow(Object.fromEntries(columns.map((c,i)=>[c.key,totalValues[i]])));total.font={bold:true};total.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFE8EDF3'}};deadlineStyle(total);total.commit();sheet.commit();
  const summary=workbook.addWorksheet('Resumo operacional');summary.columns=[{header:'Situação',key:'label',width:42},{header:'Viagens',key:'count',width:18}];for(const s of result.statusSummary){if(!s.count)continue;const r=summary.addRow({label:s.label,count:s.count});r.getCell(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+s.color.replace('#','')}};r.commit();}summary.addRow({label:'Total de viagens da consulta',count:result.total}).commit();summary.addRow({label:'Cavalos vinculados',count:totals.tractor}).commit();summary.addRow({label:'Cavalos únicos',count:totals.uniqueTractors}).commit();summary.addRow({label:'Carretas vinculadas',count:totals.trailer1+totals.trailer2}).commit();summary.addRow({label:'Carretas únicas',count:totals.uniqueTrailers}).commit();summary.addRow({label:'Veículos únicos',count:totals.uniqueVehicles}).commit();summary.commit();
  const metadata=workbook.addWorksheet('Abrangência');
  metadata.columns=[{width:25},{width:100}];
  metadata.addRow(['Filial',result.branchUnit!.code+' — '+result.branchUnit!.name]).commit();
  metadata.addRow(['Geração (horário da Bahia)',timestamp(new Date())]).commit();
  metadata.addRow(['Critério de contagem',result.unit]).commit();
  metadata.addRow(['Data operacional',result.day]).commit();
  metadata.addRow(['Período exibido',q.deadlinePreset==='all'?'Todos os vencimentos':q.deadlinePreset==='specific'?String(q.displayDates||''):result.window.from+' a '+result.window.to]).commit();
  metadata.addRow(['Abrangência',result.scope]).commit();
  metadata.addRow(['Filtros',JSON.stringify(Object.fromEntries(Object.entries(q).filter(([k])=>!['columns','widths','matrixDates','page','pageSize'].includes(k))))]).commit();
  metadata.addRow(['Total Geral','Inclui antes, dentro, após o período e sem prazo. CT-es e RPS fazem parte do total de documentos.']).commit();
  metadata.addRow(['Veículos','O rodapé conta vínculos e o resumo informa placas únicas.']).commit();
  metadata.commit();await workbook.commit();return;
 }
 if(format==='csv'){
  const escape=(v:any)=>'"'+String(v??'').replace(/^(\s*[=+@\-\t\r])/ ,"'$1").replaceAll('"','""')+'"';res.write('\uFEFF'+columns.map(c=>escape(c.label)).join(';')+'\r\n');
  for(const row of rows)res.write(columns.map(c=>escape(row[c.key])).join(';')+'\r\n');if(labelIndex<0)res.write(escape('Total geral da consulta')+'\r\n');res.write(totalValues.map(escape).join(';')+'\r\n');res.end();return;
 }
 const pdf=new PDFDocument({layout:'landscape',margin:24});pdf.pipe(res);pdf.fontSize(15).text('Relação Operacional — '+result.branchUnit!.code+' · '+result.day);pdf.fontSize(8).text('Gerado em '+timestamp(new Date())).text(result.scope);
 for(const row of rows)pdf.moveDown().text(columns.map(c=>c.label+': '+String(row[c.key]??'')).join(' · '));pdf.moveDown().text('Total Geral: '+result.totals.totalGeneral+' · Viagens: '+result.total);pdf.end();
}
