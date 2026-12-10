import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clock3, Plus } from 'lucide-react';
import { can, number, today } from '../api';
import { usePortal } from '../App';
import { Button, Field } from '../ui';
import { AppointmentForm } from './Local';
import { Head, Pager, Result, root, stamp, useFilters, useRead, type Row } from './common';
import './appointment-calendar.css';
import {AppointmentSuggestions} from './AppointmentSuggestions';
import {useMediaQuery} from '../layout/useMediaQuery';

import {appointmentStatus as statuses} from './appointment-status';
import {validDay} from './route-values';
const modes:Record<string,string>={day:'Dia',week:'Semana',month:'Mês',list:'Lista',timeline:'Linha do tempo',risk:'Agendamentos em risco'};
const shiftDay=(day:string,delta:number)=>new Date(Date.parse(day+'T12:00:00Z')+delta*86400000).toISOString().slice(0,10);
function interval(day:string,mode:string){
  let start=day,end=shiftDay(day,1);
  if(mode==='week'){start=shiftDay(day,-((new Date(day+'T12:00:00Z').getUTCDay()+6)%7));end=shiftDay(start,7);}
  if(mode==='month'){start=day.slice(0,7)+'-01';const next=new Date(start+'T12:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);end=next.toISOString().slice(0,10);}
  return {start,end};
}
const timeOf=(value?:string)=>value?new Date(value).toLocaleTimeString('pt-BR',{timeZone:'America/Bahia',hour:'2-digit',minute:'2-digit'}):'Sem horário';

function WindowHistory({id}:{id:string}) {
  const [open,setOpen]=useState(false);
  const history=useRead('appointments/'+id+'/history',open);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Histórico do agendamento</summary>
    {open&&<Result q={history}>{data=>data.rows.length?<ol>{data.rows.map((event:Row)=><li key={event.id}>
      <strong>{statuses[event.status]||event.status}</strong> · {stamp(event.created_at)} · {event.author}
      {event.previous_start&&<div>Janela anterior: {stamp(event.previous_start)} – {stamp(event.previous_end)}</div>}
      {event.window_start&&<div>Janela registrada: {stamp(event.window_start)} – {stamp(event.window_end)}</div>}
      {event.reason&&<div>Motivo: {event.reason}</div>}
    </li>)}</ol>:<p>Nenhuma alteração registrada.</p>}</Result>}
  </details>;
}

export function AppointmentCalendar(){
  const compact=useMediaQuery('(max-width: 720px)');
  const {user}=usePortal(),{params,set,page}=useFilters();
  const [,setParams]=useSearchParams();
  const mode=Object.hasOwn(modes,params.get('view')||'')?params.get('view')!:'month';
  const requestedDay=params.get('day');
  const date=validDay(requestedDay)?requestedDay:today(),range=interval(date,mode);
  useEffect(()=>{
    if(requestedDay && !validDay(requestedDay))setParams(previous=>{
      const next=new URLSearchParams(previous);next.delete('day');next.delete('page');return next;
    },{replace:true});
  },[requestedDay,setParams]);
  const query=new URLSearchParams(params);query.delete('view');query.delete('day');query.set('pageSize','100');
  if(['day','week','month','timeline'].includes(mode)){query.set('from',range.start+'T00:00:00-03:00');query.set('to',range.end+'T00:00:00-03:00');}
  if(mode==='risk')query.set('riskOnly','true');else query.delete('riskOnly');
  const overview=mode==='month'||mode==='week';
  if(overview){query.set('calendar','true');query.delete('page');}
  else query.delete('calendar');
  const q=useRead('appointments?'+query),[editing,setEditing]=useState<Row|null>(null);
  const writable=can(user,'operational','schedule');
  const openDay=(day:string)=>{
    const next=new URLSearchParams(params);
    next.set('view','day');next.set('day',day);next.delete('page');
    setParams(next);
  };
  const move=(direction:number)=>{if(mode==='month'){const d=new Date(date.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+direction);set('day',d.toISOString().slice(0,10));}else set('day',shiftDay(date,direction*(mode==='week'?7:1)));};
  function card(row:Row){return <article key={row.id} className={'appointment-card '+row.status+(row.risk===true?' risk':'')}>
    <div className="appointment-card-heading"><strong>{row.details?.customer||row.document_numbers?.slice(0,2).join(' · ')||'Agendamento'}</strong><span>{statuses[row.status]||row.status}</span></div>
    <p><Clock3 size={13}/>{timeOf(row.window_start)} → {timeOf(row.window_end)}</p>
    <small>{row.documents.length} documentos · {number(row.volumes)} volumes</small>
    {row.details?.address&&<small>{row.details.address}</small>}
    <p className={'appointment-risk '+(row.risk===true?'warning':'')} title={row.riskReason}>{row.risk===true?'Em risco':row.risk===false?'Viável nas premissas atuais':'Risco não determinado'}</p>
    <details><summary>Premissas e localização da carga</summary><p>{row.riskReason}</p>{row.estimatedReady&&<p>Disponibilidade estimada: {stamp(row.estimatedReady)}</p>}<p>{(row.branches||[]).join(' · ')}</p><p>{(row.statuses||[]).join(' · ')}</p><p>{row.document_numbers.join(' · ')}</p></details>
    <WindowHistory id={row.id}/>
    <div className="ssa-actions">{writable&&<Button variant="ghost" onClick={()=>setEditing(row)}>Atualizar agendamento</Button>}{row.documents.length===1&&<Link to={root+'documentos/'+row.documents[0]}>Documento</Link>}</div>
  </article>;}
  return <><Head title="Central de agendamentos" sub="Janelas confirmadas, solicitações e riscos com origem e premissas explícitas.">{writable&&<Button onClick={()=>setEditing({documents:params.get('documentId')?[params.get('documentId')]:[]})}><Plus size={16}/>Novo agendamento</Button>}</Head>
    <section className="panel appointment-controls"><nav className="ssa-tabs" aria-label="Visualização dos agendamentos">{Object.entries(modes).map(([key,label])=><button key={key} aria-current={mode===key?'page':undefined} onClick={()=>set('view',key)}>{label}</button>)}</nav><div className="ssa-toolbar">
      {!['list','risk'].includes(mode)&&<><Button variant="ghost" aria-label="Período anterior" onClick={()=>move(-1)}><ChevronLeft size={18}/></Button><Field label="Data de referência"><input type="date" value={date} onChange={e=>{if(validDay(e.target.value))set('day',e.target.value);}}/></Field><Button variant="ghost" aria-label="Próximo período" onClick={()=>move(1)}><ChevronRight size={18}/></Button></>}
      {['list','risk'].includes(mode)&&<p role="status">Consulta de todos os períodos, incluindo agendamentos sem janela definida.</p>}
      <Field label="Situação do agendamento"><select value={params.get('status')||''} onChange={e=>set('status',e.target.value)}><option value="">Todas</option>{Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><Link to={root+'documentos?filter=scheduling'}>Documentos que precisam de conferência do agendamento</Link>
    </div>
    <form className="ssa-toolbar" key={JSON.stringify([params.get('recipient'),params.get('unit')])} onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget),next=new URLSearchParams(params);
      for(const key of ['recipient','unit']){
        const value=String(fields.get(key)||'').trim();
        if(value)next.set(key,value);else next.delete(key);
      }
      next.delete('page');setParams(next,{replace:true});
    }}>
      <Field label="Destinatário"><input name="recipient" maxLength={150} defaultValue={params.get('recipient')||''}/></Field>
      <Field label="Filial atual"><input name="unit" maxLength={150} defaultValue={params.get('unit')||''}/></Field>
      <Button variant="secondary" type="submit">Filtrar agendamentos</Button>
    </form></section>
    <Result q={q}>{d=>{
      const days=Array.from({length:Math.round((Date.parse(range.end)-Date.parse(range.start))/86400000)},(_,index)=>shiftDay(range.start,index));
      const offset=(new Date(range.start+'T12:00:00Z').getUTCDay()+6)%7;
      const indicators=<div className="ssa-kpis">{[['needed','Necessitam agendamento'],['pending','Aguardam confirmação'],['confirmed','Confirmados'],['today','Hoje'],['tomorrow','Amanhã'],['reschedule','Reagendamentos']].map(([key,label])=><article className="panel ssa-kpi" key={key}><span>{label}</span><strong>{number(d.summary[key])}</strong></article>)}</div>;
      return <>{compact?<details className="appointment-indicators"><summary>Indicadores de agendamento</summary>{indicators}</details>:indicators}
        {overview?<p className="notice">{d.total?`${number(d.total)} ${d.total===1?'agendamento':'agendamentos'} no período. Selecione um dia destacado para consultar as janelas.`:'Nenhum agendamento no período para os filtros selecionados.'}</p>:
          d.rows.length>0&&<p className="notice">{number(d.total)} {d.total===1?'agendamento':'agendamentos'} na consulta. {mode==='risk'?d.riskPopulation:'Agendamentos sem janela estão no modo Lista.'}</p>}
        {overview?<section className={'appointment-calendar '+mode} aria-label="Calendário operacional">
          {mode==='month'&&<h2 className="calendar-month-title">{new Date(range.start+'T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'})}</h2>}
          {mode==='month'&&['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(label=><div className="appointment-weekday" key={label}>{label}</div>)}
          {mode==='month'&&Array.from({length:offset},(_,index)=><div className="appointment-gap" key={'gap'+index}/>)}
          {days.map(day=>{
            const count=d.days.find((item:{day:string})=>item.day===day)?.total||0;
            const dateLabel=new Date(day+'T12:00:00Z').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
            const isToday=day===today();
            const dayText = mode === 'month' ? String(Number(day.slice(-2))) : dateLabel;
            const contents=<><time dateTime={day} aria-label={count ? undefined : dateLabel} aria-current={isToday?'date':undefined}>{dayText}</time>{' '}
              {count>0&&<span className="calendar-count">{number(count)}<span> {count===1?'agendamento':'agendamentos'}</span></span>}</>;
            return <div className={'appointment-day '+(isToday?'today':'')} key={day}>
              {count>0?<button type="button" onClick={()=>openDay(day)} aria-description={dateLabel}>{contents}</button>:contents}
            </div>;
          })}
        </section>:<section className={'appointment-list '+(mode==='timeline'?'timeline':'')} aria-label={modes[mode]}>{d.rows.map((row:Row)=><div className="appointment-list-entry" key={row.id}><time>{row.window_start?stamp(row.window_start):'Sem janela definida'}</time>{card(row)}</div>)}{!d.rows.length&&<p className="notice">Nenhum agendamento para os filtros selecionados.</p>}</section>}
        {!overview&&d.total>d.pageSize&&<Pager total={d.total} page={page} size={d.pageSize} set={n=>set('page',String(n))}/>}
      </>;
    }}</Result>{writable&&<AppointmentSuggestions/>}{editing&&<AppointmentForm record={editing} close={()=>{setEditing(null);void q.refetch();}}/>}</>;
}
