import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { Actor, authorize } from '../access';
import { db } from '../db';
import { conditions, facts, documentColumns, bahiaDay,horizonOf,checkedDay } from './deadlines';
import {trips} from './queries';
import { dashboard } from './dashboard';
import {exportTower} from './tower-export';
type Kind='documents'|'trips'|'matrix'|'yard'|'docks'|'appointments'|'imports'|'history'|'treatments'|'summary';
type Report={id:string;label:string;kind:Kind;filter?:string};
export const reports:Report[]=[
 {id:'matrix',label:'Tabela dinâmica por carreta',kind:'matrix'},{id:'documents',label:'Documentos logísticos',kind:'documents'},
 {id:'trips',label:'Volumes por carreta',kind:'trips'},{id:'daily',label:'Resumo diário da operação',kind:'summary'},
 {id:'transfer',label:'Carretas em transferência',kind:'trips',filter:'transfer'},{id:'waiting',label:'Carretas no pátio',kind:'trips',filter:'yard'},
 {id:'unloading',label:'Carretas em descarregamento',kind:'trips',filter:'unloading'},{id:'completed',label:'Descargas concluídas',kind:'yard',filter:'finished'},
 {id:'yard-time',label:'Tempo de permanência no pátio',kind:'yard'},{id:'productivity',label:'Produtividade de descarga',kind:'yard'},
 {id:'docks',label:'Ocupação de docas',kind:'docks'},{id:'overdue',label:'Documentos vencidos',kind:'documents',filter:'overdue'},
 {id:'tomorrow',label:'Documentos vencendo amanhã',kind:'documents',filter:'tomorrow'},{id:'branch',label:'Documentos por filial atual',kind:'documents'},
 {id:'line',label:'Documentos por linha de viagem',kind:'documents'},{id:'warehouse',label:'Mercadorias em SSA segundo a base',kind:'documents',filter:'ssa'},
 {id:'appointments',label:'Agendamentos',kind:'appointments'},{id:'risk',label:'Viagens em risco',kind:'trips',filter:'risk'},{id:'occurrences',label:'Ocorrências',kind:'documents',filter:'occurrence'},
 {id:'treatments',label:'Tratamentos pendentes',kind:'treatments'},{id:'changed',label:'Alterações de previsão de entrega',kind:'documents',filter:'changed'},
 {id:'history',label:'Comparativo diário',kind:'history'},{id:'imports',label:'Histórico de importações',kind:'imports'}];
reports.push({id:'snapshot',label:'Documentos do retrato histórico',kind:'history'});
const dayLabel=(day:string,n:number)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10).split('-').reverse().join('/');
async function* records(branch:string,r:Report,q:any):AsyncGenerator<Record<string,any>>{
 const day=bahiaDay(),h=horizonOf(q.horizon), scope={...q,filter:r.filter||q.filter};
 if(r.kind==='documents'){
   let after='00000000-0000-0000-0000-000000000000';
   for(;;){
    const rows=await db.$queryRaw<any[]>(Prisma.sql`${facts(branch,day,h,q.deadlineMode)}, selected AS (SELECT ${documentColumns},data->>'BF' AS line FROM facts ${conditions(scope)}) SELECT * FROM selected WHERE id>${after}::uuid ORDER BY id LIMIT 1000`);
    for(const x of rows)yield {Documento:x.number,Série:x.series,Tipo:x.type,Status:x.status,'Etapa local':x.localStatus,Filial:x.branch,Região:x.region,'Cidade destino':x.city,Viagem:x.trip,Linha:x.line,Volumes:x.volumes,Peso:x.weight,Prazo:x.due,Situação:x.deadlineStatus,Prioridade:x.priority,Ocorrência:x.occurrence};
    if(rows.length<1000)break;after=rows.at(-1).id;
   }return;
 }
 if(r.kind==='trips'||r.kind==='matrix'){
   for(let page=1;;page++){
    const result=await trips(branch,{...scope,pageSize:200,page});for(const x of result.items){
     const row:Record<string,any>={Viagem:x.trip,Status:x.status,Linha:x.line,Motorista:x.driver,Cavalo:x.tractor,'Carreta 1':x.trailer1,'Carreta 2':x.trailer2,Volumes:x.volumes,'Km restantes':x.distanceKm,Localização:x.location,Prioridade:x.priority};
     if(r.kind==='matrix'){
       const field=['volumes','cte','rps','scheduled','critical'].includes(q.mode)?q.mode:'docs';
       row.Vencidos=x.buckets.overdue?.[field]||0;
       for(let n=0;n<=h;n++)row[(n===1?'Amanhã · ':'')+dayLabel(day,n)]=x.buckets['d'+n]?.[field]||0;
       row.Outros=x.buckets.other?.[field]||0;row['Sem prazo']=x.buckets.none?.[field]||0;row['Total geral']=Object.values(x.buckets).reduce((sum:number,b:any)=>sum+Number(b[field]||0),0);
     }else row.Documentos=x.docs;
     yield row;
    }if(page*200>=result.total)break;
   }return;
 }
 if(r.kind==='summary'){yield {Resumo:(await dashboard(branch)).summary};return;}
 if(r.id==='snapshot'){
  const selected=checkedDay(q.day);let after='';
  for(;;){const rows=await db.$queryRaw<any[]>`SELECT record_id,data FROM ssa_snapshot_records WHERE branch_id=${branch}::uuid AND day=${selected}::date AND kind='documents' AND record_id>${after} ORDER BY record_id LIMIT 1000`;
   for(const r of rows)yield {Dia:selected,Documento:r.data.number,Tipo:r.data.type,Status:r.data.status,'Status local':r.data.localStatus,Filial:r.data.branch,Viagem:r.data.trip,Volumes:r.data.volumes,Prazo:r.data.due,Prioridade:r.data.priority};
   if(rows.length<1000)break;after=rows.at(-1).record_id;
  }return;
 }
 const queries:{[K in Kind]?:Prisma.Sql}={
  yard:Prisma.sql`SELECT trip AS "Viagem",status AS "Etapa",expected AS "Previstos",confirmed AS "Confirmados",arrived_at AS "Chegada",finished_at AS "Conclusão", round(extract(epoch from started_at-arrived_at)/60) AS "Pátio (min)",round(confirmed*3600/nullif(extract(epoch from coalesce(finished_at,now())-started_at)-pause_seconds,0),1) AS "Volumes por hora" FROM ssa_unloading WHERE branch_id=${branch}::uuid AND (${r.id}<>'completed' OR finished_at IS NOT NULL) ORDER BY arrived_at DESC`,
  docks:Prisma.sql`SELECT d.name AS "Doca",coalesce(u.status,CASE WHEN r.id IS NOT NULL THEN 'reserved' ELSE d.status END) AS "Situação",coalesce(u.trip,r.trip) AS "Viagem",u.expected AS "Previstos",u.confirmed AS "Confirmados",r.created_at AS "Reserva" FROM ssa_docks d LEFT JOIN ssa_unloading u ON u.dock_id=d.id AND u.status<>'released' LEFT JOIN ssa_dock_reservations r ON r.dock_id=d.id AND r.ended_at IS NULL WHERE d.branch_id=${branch}::uuid ORDER BY d.name`,
  appointments:Prisma.sql`SELECT a.status AS "Status",window_start AS "Início",window_end AS "Fim",protocol AS "Protocolo",count(ad.document_id)::int AS "Documentos" FROM ssa_appointments a JOIN ssa_appointment_documents ad ON ad.appointment_id=a.id WHERE branch_id=${branch}::uuid GROUP BY a.id ORDER BY window_start`,
  imports:Prisma.sql`SELECT filename AS "Arquivo",mode AS "Modo",reference_at AS "Referência",published_at AS "Publicação",status AS "Situação" FROM data_import_batches WHERE branch_id=${branch}::uuid ORDER BY created_at DESC`,
  treatments:Prisma.sql`SELECT number AS "Documento",treatment AS "Tratamento",due AS "Prazo",branch AS "Filial" FROM ssa_document_facts WHERE branch_id=${branch}::uuid AND treatment<>'resolved' ORDER BY due`,
  history:Prisma.sql`SELECT day::text AS "Dia",captured_at AS "Capturado em",payload->>'summary' AS "Resumo" FROM ssa_daily_snapshots WHERE branch_id=${branch}::uuid ORDER BY day DESC`};
 for(const row of await db.$queryRaw<any[]>(queries[r.kind]!))yield row;
}
export async function exportReport(actor:Actor,id:string,q:any,res:Response){
 const r=reports.find(x=>x.id===id);if(!r||!['csv','xlsx','pdf'].includes(q.format))throw new BadRequestException('Relatório ou formato inválido.');
 if(r.kind==='imports')authorize(actor,'operational','import');
 if(r.kind==='matrix')return exportTower(actor.branchId,q,res);
 const iterator=records(actor.branchId,r,q),first=await iterator.next();const headers=first.done?['Resultado']:Object.keys(first.value);
 const format=q.format;
 res.type(format==='csv'?'text/csv; charset=utf-8':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment('ssa-'+id+'-'+bahiaDay()+'.'+format);
 const rows=async function*(){if(!first.done)yield first.value;yield*iterator;};
 const printable=(v:any)=>v==null?'':v instanceof Date?v.toLocaleString('pt-BR',{timeZone:'America/Bahia'}):String(v);
 if(format==='xlsx'){
   const w=new ExcelJS.stream.xlsx.WorkbookWriter({stream:res,useStyles:true}),s=w.addWorksheet('SSA',{views:[{state:'frozen',xSplit:1,ySplit:1}]});
   s.columns=headers.map(header=>({header,key:header,width:Math.max(16,header.length+4)}));const red=headers.findIndex(h=>h.startsWith('Amanhã · '));
   const color=(row:ExcelJS.Row)=>{if(red>=0){const c=row.getCell(red+1);c.font={color:{argb:'FF960018'},bold:true};c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFE2E5'}};}row.commit();};
   color(s.getRow(1));for await(const x of rows())color(s.addRow(Object.fromEntries(headers.map(h=>[h,x[h] instanceof Date?printable(x[h]):x[h]]))));
   s.commit();await w.commit();return;
 }
 if(format==='pdf'){const pdf=new PDFDocument({margin:36});pdf.pipe(res);pdf.fontSize(16).text(r.label+' — SSA');pdf.fontSize(9);
   for await(const x of rows()){pdf.moveDown().text(headers.map(h=>h+'  '+printable(x[h])).join('    '));}
   if(first.done)pdf.text('Nenhum registro.');pdf.end();return;
 }
 const csv=(v:any)=>'"'+printable(v).replace(/^(\s*[=+@\-\t\r])/,"'$1").replace(/"/g,'""')+'"';
 res.write('\uFEFF'+headers.map(csv).join(';')+'\r\n');for await(const x of rows())res.write(headers.map(h=>csv(x[h])).join(';')+'\r\n');res.end();
}

