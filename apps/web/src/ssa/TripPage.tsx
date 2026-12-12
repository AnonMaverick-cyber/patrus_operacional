import { PrintDocuments } from './PrintDocuments';
import { Search, ArrowLeft, ArrowRight, X, Truck, MapPin, ClipboardList, FileText, Package, Clock3, CalendarDays, CalendarCheck, Warehouse, TriangleAlert, ListChecks, History, LayoutDashboard } from 'lucide-react';
import './trip-page.css';
import { useEffect, useRef, useState, type Ref } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { usePortal } from '../App';
import { can, number } from '../api';
import { Button, Empty } from '../ui';
import { Grid, Pager, Result, display, dayLabel, docCell, root, stamp, useRead, type Row } from './common';
import { TripActions } from './Local';
import {positivePage,selectedValue} from './route-values';
import {statusLabel} from './labels';
import { OperationalTable, type OperationalColumn } from './OperationalTable';

const tabs=['Visão geral','Documentos','Volumes','Rastreamento','Prazos','Agendamentos','Descarga','Ocorrências','Tratamentos','Histórico'];
const tabIcons=[LayoutDashboard,FileText,Package,MapPin,Clock3,CalendarCheck,CalendarDays,Warehouse,TriangleAlert,ListChecks,History];
const appointmentColumns:OperationalColumn[]=[
 {id:'number',label:'Documento',cell:docCell,width:115},
 {id:'trailers',label:'Carretas no Benner',width:185,cell:row=>{
  const plates=[...new Set([row.trailer1,row.trailer2].filter(Boolean))];
  return <><span>{plates.join(' / ')||'Sem placa informada'}</span>{plates.length>1&&<small className="trip-trailer-note">Carreta da carga não identificada</small>}</>;
 }},
 {id:'appointmentNote',label:'Indicação de agendamento',width:230},
 {id:'invoice',label:'Nota fiscal',width:140},
 {id:'customer',label:'Destinatário',width:200},
 {id:'type',label:'Tipo',width:75},
 {id:'volumes',label:'Volumes',numeric:true,width:85},
];
const deadlineCriteria=[
 {bucket:'overdue',label:'Vencidos',reason:'vencidos',icon:TriangleAlert},
 {bucket:'d0',label:'Vencem hoje',reason:'vencem hoje',icon:Clock3},
 {bucket:'d1',label:'Vencem amanhã',reason:'vencem amanhã',icon:CalendarDays},
 {bucket:'d2',label:'Em dois dias',reason:'vencem em dois dias',icon:CalendarDays},
] as const;
type DeadlineBucket=(typeof deadlineCriteria)[number]['bucket'];

function TripPriorityCriteria({row, selected, buttonRef, onSelect}: {
 row:Row; selected?:DeadlineBucket; buttonRef:Ref<HTMLButtonElement>; onSelect:(bucket:DeadlineBucket)=>void;
}){
 const criteria=deadlineCriteria.map(criterion=>({...criterion,count:Number(row.buckets?.[criterion.bucket]?.docs??0)}));
 const reasons=new Set<string>(row.reasons?.filter((reason:unknown)=>typeof reason==='string'&&reason.trim())??[]);
 const automaticDisabled=reasons.delete('Prioridade automática desativada');
 const manualReason=row.override && typeof row.reason==='string' ? row.reason.trim() : '';
 if(manualReason)reasons.delete(manualReason);
 for(const {count,reason} of criteria){
  if(count)reasons.delete(count+' documento(s) '+reason);
 }
 reasons.delete('Sem critério adicional de urgência');
 const hasDocuments=Boolean(row.buckets&&row.docs);
 const hasFactors=automaticDisabled||Boolean(row.override)||reasons.size>0;
 return <section className="trip-priority" aria-label="Critérios de prioridade">
  <header className="trip-priority-head">
   <span className="trip-priority-icon"><ClipboardList size={19} aria-hidden="true"/></span>
   <div><h3>Critérios de prioridade</h3>
    {hasDocuments && <p>Selecione um prazo para ver os documentos em aberto.</p>}
   </div>
   {row.priority && <span className={'ct-priority '+row.priority} aria-label={'Prioridade '+row.priority}>{row.priority}</span>}
  </header>
  {hasDocuments && <ul className="trip-criterion-grid" aria-label="Documentos por prazo">
   {criteria.map(({bucket,label,count,icon:Icon})=><li key={bucket}>
    <button type="button" data-bucket={bucket} disabled={count===0} aria-pressed={bucket===selected}
     ref={bucket===selected?buttonRef:undefined} onClick={()=>onSelect(bucket)}>
     <span className="trip-criterion-label"><Icon size={16} aria-hidden="true"/>{label}</span>
     <span className="trip-criterion-total"><strong>{number(count)}</strong> {count===1?'documento':'documentos'}</span>
     {count>0 && <ArrowRight className="trip-criterion-arrow" size={17} aria-hidden="true"/>}
    </button>
   </li>)}
  </ul>}
  {hasFactors ? <div className="trip-priority-factors"><h4>Outros fatores</h4><ul>
   {automaticDisabled && <li>Prioridade automática desativada</li>}
   {row.override && <li><strong>Ajuste manual</strong>{manualReason && ' · '+manualReason}</li>}
   {[...reasons].map(reason=><li key={reason}>{reason}</li>)}
  </ul></div> : !hasDocuments && <p className="trip-priority-empty">Sem critério adicional de urgência.</p>}
 </section>;
}

export function TripPage(){
 const {trip=''}=useParams(),[params,setParams]=useSearchParams(),page=positivePage(params.get('page')),tab=selectedValue(params.get('tab'),tabs,'Visão geral');
 const appointments=tab==='Agendamentos';
 const relation=appointments||['Documentos','Volumes','Prazos','Ocorrências'].includes(tab);
 const term=relation ? params.get('q')||'' : '';
 const trailer=appointments ? params.get('carreta')?.trim()||'' : '';
 const criterion=tab==='Visão geral'?deadlineCriteria.find(({bucket})=>bucket===params.get('prazo')):undefined;
 const query=new URLSearchParams({page:String(relation?page:1)});
 if(term)query.set('q',term);
 if(tab==='Volumes')query.set('documentSort','volumes');
 if(tab==='Ocorrências')query.set('documentFilter','occurrence');
 if(appointments){
  query.set('documentFilter','appointment');
  if(trailer)query.set('trailer',trailer);
 }
 const q=useRead('trips/'+encodeURIComponent(trip)+'?'+query),[operate,setOperate]=useState(false),{user}=usePortal();
 const deadlineQuery=new URLSearchParams({
  tripQuery:new URLSearchParams({trip,includeDistributed:'true',horizon:'7'}).toString(),
  filter:'open',bucket:criterion?.bucket??'',horizon:'7',documentSort:'deadline',page:String(page),
 });
 const deadlineDocs=useRead<{items:Row[];total:number;pageSize:number}>('documents?'+deadlineQuery,Boolean(criterion));
 const [selected,setSelected]=useState<Record<string,Row>>({});
 useEffect(()=>setSelected({}),[trip,tab,term,trailer,criterion?.bucket,user.branchId]);
 const printQuery=new URLSearchParams(query);
 printQuery.delete('page');
 printQuery.set('trip',trip);
 printQuery.set('includeDelivered',appointments?'false':'true');
 function selectableTable(rows:Row[],columns:OperationalColumn[],total:number,filters=printQuery,showPageTotals=true){
   const selection=Object.fromEntries(Object.keys(selected).map(id=>[id,true]));
   return <>
     <div className="trip-print-actions">
       <PrintDocuments title={'Documentos da viagem '+trip} query={filters} selectedRows={Object.values(selected)} disabled={!total}/>
       {Object.keys(selected).length>0&&<button type="button" className="text-button" onClick={()=>setSelected({})}>Limpar seleção</button>}
     </div>
     <OperationalTable persistSettings={false} showPageTotals={showPageTotals} rows={rows} columns={columns} selection={selection}
       onSelection={next=>setSelected(previous=>{
         const updated={...previous};
         for(const row of rows){if(next[row.id])updated[row.id]=row;else delete updated[row.id];}
         return updated;
       })}/>
   </>;
 }
 const criteriaResult=useRef<HTMLElement>(null);
 const activeCriterion=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(criterion)criteriaResult.current?.focus();},[criterion,q.isPending]);
 const change=(key:string,value:string)=>{
  const next=new URLSearchParams(params);
  if(value)next.set(key,value);else next.delete(key);
  if(key==='carreta')next.delete('page');
  if(key==='tab'){next.delete('page');next.delete('q');next.delete('prazo');next.delete('carreta');}
  setParams(next);
 };
 const selectCriterion=(bucket?:DeadlineBucket)=>{
  if(!bucket)activeCriterion.current?.focus();
  if(bucket===criterion?.bucket){if(bucket)criteriaResult.current?.focus();return;}
  const next=new URLSearchParams(params);
  if(bucket)next.set('prazo',bucket);else next.delete('prazo');
  next.delete('page');
  setParams(next);
 };
 const search=(value:string)=>{
   const next=new URLSearchParams(params);
   if(!relation){next.set('tab','Documentos');next.delete('prazo');next.delete('carreta');}
   next.delete('page');
   if(value.trim())next.set('q',value.trim());else next.delete('q');
   setParams(next);
 };
 return <Result q={q}>{d=>{const r=d.trip,docs=d.documents.items,session=d.session;
 const columns:OperationalColumn[]=[
  {id:'number',label:'Documento',width:140,cell:x=><>{docCell(x)}{x.appointmentNote&&<span className="trip-appointment-note"><CalendarDays size={14} aria-hidden="true"/>Agendamento · {x.appointmentNote}</span>}</>},
  {id:'type',label:'Tipo',width:76},
  {id:'invoice',label:'Nota fiscal',width:132},
  {id:'customer',label:'Destinatário',width:280},
  {id:'volumes',label:'Volumes',numeric:true,width:90},
  {id:'originalDue',label:'Prazo original',width:110,cell:x=>dayLabel(x.originalDue)},
  {id:'currentDue',label:'Prazo atualizado',width:130,cell:x=>dayLabel(x.currentDue)},
  {id:'priority',label:'Prioridade',width:90},
  {id:'physical',label:'Confirmação física',width:210},
 ];
 const facts=[['Motorista',r.driver],['Cavalo',r.tractor],['Carreta 1',r.trailer1],['Carreta 2',r.trailer2],['Origem',r.origin],['Previsão a SSA',r.etaScope==='destination'?stamp(r.eta):'Sem previsão confirmada']];
 const trailerOptions=[...new Set([r.trailer1,r.trailer2,trailer].map(plate=>plate?.trim()).filter(Boolean))];
 const printColumn:OperationalColumn={id:'print',label:'Impressão',cell:doc=><PrintDocuments documentRow={doc} title={[doc.type,doc.number].filter(Boolean).join(' ')}/>};
 const metrics=[['Documentos',r.docs??d.documents.total],['Volumes previstos',r.volumes??session?.expected],['Volumes registrados',session?.confirmed],['CT-es',r.cte],['RPS',r.rps]];
 return <div className="trip-view">
   <header className="trip-hero">
     <Link to={root+'torre'}><ArrowLeft size={15}/>Voltar à torre</Link>
     <div className="trip-title"><Truck size={26} aria-hidden="true"/><h1>Viagem {trip}</h1>
       {can(user,'operational','create')&&<Button onClick={()=>setOperate(true)}>Operar viagem</Button>}
     </div>
     <div className="trip-context">{r.line&&<strong><MapPin size={15}/>{r.line}</strong>}{r.status&&<span>{r.status}</span>}{r.priority&&<span>Prioridade {r.priority}</span>}</div>
   </header>
   <dl className="trip-facts">{facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{display(value)}</dd></div>)}</dl>
   <section className="panel trip-work">
     <nav className="trip-tabs" aria-label="Detalhes da viagem">{tabs.map((t,i)=>{const Icon=tabIcons[i];return <button type="button" key={t} aria-current={t===tab?'page':undefined} onClick={()=>change('tab',t)}><Icon size={15} aria-hidden="true"/>{t}</button>;})}</nav>
     <label className="trip-switch">Detalhes da viagem<select value={tab} onChange={event=>change('tab',event.target.value)}>{tabs.map(t=><option key={t}>{t}</option>)}</select></label>
     <div className="trip-content" key={tab}><h2>{tab}</h2>
     {tab==='Visão geral'&&<>
       <dl className="trip-metrics trip-overview-metrics">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value==null?'—':number(Number(value))}</dd></div>)}</dl>
       <TripPriorityCriteria row={r} selected={criterion?.bucket} buttonRef={activeCriterion} onSelect={selectCriterion}/>
       {criterion && <section ref={criteriaResult} tabIndex={-1} className="trip-criterion-result" aria-label={'Documentos · '+criterion.label}>
        <header>
         <h3>Documentos · {criterion.label}</h3>
         <button type="button" className="text-button" onClick={()=>selectCriterion()}><X size={15} aria-hidden="true"/>Limpar critério</button>
        </header>
        <Result q={deadlineDocs} loadingVariant="table">{filtered=><>
         <p role="status"><strong>{number(filtered.total)}</strong> {filtered.total===1?'documento encontrado':'documentos encontrados'}</p>
         {selectableTable(filtered.items,[
          ...columns.filter(column=>['number','type','invoice','customer'].includes(column.id)),printColumn,
          {id:'priority',label:'Prioridade',cell:doc=>doc.priority?<span className={'ct-priority '+doc.priority}>{doc.priority}</span>:'—'},
          {id:'due',label:'Prazo considerado',cell:doc=>dayLabel(doc.due)},
         ],filtered.total,deadlineQuery,false)}
         {filtered.total>filtered.pageSize && <Pager total={filtered.total} page={page} size={filtered.pageSize} set={n=>change('page',String(n))}/>}
        </>}</Result>
       </section>}
     </>}
 {(relation||tab==='Visão geral')&&<form className="trip-search" role="search" aria-label="Pesquisar documentos da viagem" onSubmit={event=>{event.preventDefault();search(String(new FormData(event.currentTarget).get('term')||''));}}>
   <label><Search size={16} aria-hidden="true"/><input key={term} type="search" name="term" maxLength={150} defaultValue={term}
    aria-label={appointments?'Documento, nota fiscal, destinatário ou placa':'Documento, nota fiscal ou destinatário'}
    placeholder={appointments?'Documento, NF, destinatário ou placa':'Documento, NF ou destinatário'}/></label>
   {appointments&&trailerOptions.length>0&&<select className="trip-appointment-filter" aria-label="Filtrar por carreta"
    value={trailer} onChange={event=>change('carreta',event.target.value)}>
    <option value="">Todas as carretas</option>
    {trailerOptions.map(plate=><option key={plate} value={plate}>{plate}</option>)}
   </select>}
   <Button type="submit">Pesquisar</Button>{term&&<button className="text-button" type="button" onClick={()=>search('')}>Limpar</button>}
 </form>}
 {appointments&&<>{d.documents.total>0?<><p role="status">{number(d.documents.total)} {d.documents.total===1?'documento com indicação de agendamento':'documentos com indicação de agendamento'}</p>
   {selectableTable(docs,appointmentColumns,d.documents.total)}
 </>:<Empty title={term||trailer?'Nenhum agendamento encontrado para os filtros aplicados.':'Nenhum documento com indicação de agendamento nesta viagem.'} description=""/>}
   {(page>1||d.documents.total>d.documents.pageSize)&&<Pager total={d.documents.total} page={page} size={d.documents.pageSize} set={n=>change('page',String(n))}/>}
 </>}
 {relation&&!appointments&&<>
   {tab==='Volumes'&&<dl className="trip-metrics"><div><dt>Volumes nos documentos encontrados</dt><dd>{display(d.documents.totals?.volumes)}</dd></div><div><dt>Registrados na descarga da viagem</dt><dd>{display(session?.confirmed)}</dd></div></dl>}
   <p>{number(d.documents.total)} {d.documents.total===1?'documento':'documentos'}</p>
   {selectableTable(docs,tab==='Volumes'?columns.filter(c=>['number','customer','volumes','physical'].includes(c.id)):tab==='Prazos'?columns.filter(c=>['number','originalDue','currentDue','priority'].includes(c.id)):tab==='Ocorrências'?[...columns,{id:'occurrence',label:'Ocorrência'}]:[...columns,printColumn],d.documents.total)}
   <Pager total={d.documents.total} page={page} size={d.documents.pageSize} set={n=>change('page',String(n))}/>
 </>}
 {tab==='Rastreamento'&&<><p>Previsões e posições conservam a referência da captura. Uma posição GPS não confirma uma chegada física.</p><Grid rows={d.tracking} cols={[[ 'Captura',x=>stamp(x.capturedAt)],['Última posição',x=>stamp(x.observedAt)],['Localização',x=>display(x.data?.location)],['Distância',x=>display(x.data?.distanceKm)],['Referência da distância',x=>display(x.data?.extra?.distanceScope)],['Previsão',x=>stamp(x.data?.extra?.eta)],['Referência da previsão',x=>display(x.data?.extra?.etaScope)]]}/><Link to={root+'apisul?q='+encodeURIComponent(trip)}>Conferir correspondência de rastreamento</Link></>}
 {tab==='Descarga'&&(session?<><dl className="ssa-facts">{[['Etapa',session.status],['Chegada confirmada',stamp(session.arrived_at)],['Início',stamp(session.started_at)],['Conclusão',stamp(session.finished_at)],['Liberação',stamp(session.released_at)],['Previstos',session.expected],['Registrados',session.confirmed]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl></>:<p>Não há chegada física confirmada nesta viagem.</p>)}
 {tab==='Descarga'&&d.unloadingHistory?.length>0&&<><h2>Conciliação Benner</h2><Grid rows={d.unloadingHistory} cols={[
  ['Referência',x=>stamp(x.reference_at)],['Iniciais','initial'],['Conciliados','conciliated'],['Restantes',x=>number(Math.max(0,x.initial-x.conciliated))],
  ['Em outra viagem','transferred'],['Sem conciliação','unknown'],['Divergências','discrepancies'],
  ['Estimativa',x=>x.initial>0?Math.round(100*x.conciliated/x.initial)+'%':'—'],
 ]}/></>}
 {tab==='Tratamentos'&&<Grid empty="Nenhum tratamento registrado nesta viagem." rows={d.treatments} cols={[[ 'Documento','document'],['Situação',x=>statusLabel(x.status)],['Responsável','assignee'],['Justificativa','note'],['Próxima ação','nextAction'],['Registro',x=>stamp(x.createdAt)]]}/>}
 {tab==='Histórico'&&<><Grid empty="Nenhum evento registrado nesta viagem." rows={d.events} cols={[[ 'Data',x=>stamp(x.createdAt)],['Evento',x=>statusLabel(x.kind)],['Fonte',x=>statusLabel(x.source)],['Responsável','userName']]}/></>}
 </div></section>{operate&&<TripActions trip={r} close={()=>setOperate(false)}/>}</div>;
 }}</Result>;
}
