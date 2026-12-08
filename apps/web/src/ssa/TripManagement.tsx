import {useState,type CSSProperties} from 'react';
import {ArrowUpRight, ChevronLeft, ChevronRight, Flag, MapPin} from 'lucide-react';
import {number} from '../api';
import {ArrivalCell, LocationCell, StatusBadge} from './TowerVisuals';
import {TripDocumentSignals} from './TripDocumentSignals';
import {DeadlineLoadTable,deadlineLoad} from './DeadlineLoadTable';
import {dayLabel,type Row} from './common';
import './trip-management.css';

type SummaryProps = {
  data: Row;
  critical: boolean;
  toggleCritical: () => void;
};

export function ManagementSummary({data, critical, toggleCritical}: SummaryProps) {
  const stages = (data.statusSummary || []).filter((stage: Row) => stage.count > 0)
    .sort((a: Row,b: Row) => b.count-a.count);
  return <section className="mg-summary" aria-label="Resumo gerencial da consulta">
    <div className="mg-critical"><h2><Flag size={15}/>Viagens críticas</h2>
      <strong>{number(data.totals.criticalTrips)}</strong>
      <button aria-pressed={critical} onClick={toggleCritical}>{critical?'Remover filtro de críticas':'Ver viagens críticas'} <ChevronRight size={15}/></button>
    </div>
    <div className="mg-flow"><header><h2>Distribuição por etapa</h2><span>{number(data.total)} viagens</span></header>
      {stages.length ? <><div className="mg-flow-bar" aria-hidden="true">{stages.map((s:Row)=><i key={s.key} style={{flexGrow:s.count,background:s.color}}/>)}</div>
      <ul>{stages.map((s:Row)=><li key={s.key}><i aria-hidden="true" style={{background:s.color}}/><span>{s.label}</span><strong>{number(s.count)}</strong></li>)}</ul></> : <p>Nenhuma etapa com viagens na consulta.</p>}
    </div>
  </section>;
}

type ListProps = {
  rows: Row[];
  planningDates?: string[];
  openTrip: (trip:string)=>void;
  openDocuments: (row:Row,label:string,slice:Record<string,string>)=>void;
};

export function ManagementList({rows, planningDates, openTrip, openDocuments}:ListProps) {
  const [chosen,setChosen]=useState('');
  const index=Math.max(0,rows.findIndex(row=>row.trip===chosen));
  const current=rows[index];
  if(!current)return <p className="op-empty">Nenhuma viagem corresponde aos filtros da consulta.</p>;
  return <div className="mg-inspector">
    <section className="mg-queue" aria-label="Selecionar viagem">
      <h3>Viagens nesta página <span>{number(rows.length)}</span></h3>
      <div className="mg-mobile-picker">
        <label>Selecionar viagem<select value={current.trip} onChange={e=>setChosen(e.target.value)}>
          {rows.map(row=><option key={row.trip} value={row.trip}>{row.trip} · {row.line || row.status}</option>)}
        </select></label>
        {rows.length>1&&<div className="mg-trip-navigation" role="group" aria-label="Navegação entre as viagens desta página">
          <button type="button" aria-label="Viagem anterior" disabled={index===0}
            onClick={()=>setChosen(rows[index-1].trip)}><ChevronLeft size={18}/></button>
          <span aria-live="polite">Viagem {number(index+1)} de {number(rows.length)}</span>
          <button type="button" aria-label="Próxima viagem" disabled={index===rows.length-1}
            onClick={()=>setChosen(rows[index+1].trip)}><ChevronRight size={18}/></button>
        </div>}
      </div>
      <ul>{rows.map(row=><li key={row.trip}><button aria-pressed={row.trip===current.trip} onClick={()=>setChosen(row.trip)}>
        <strong>{row.trip}</strong>{row.priority&&<b className="mg-priority" data-priority={row.priority}>{row.priority}</b>}
        <span>{row.line || [row.origin,row.destination].filter(Boolean).join(' → ') || 'Rota não informada'}</span>
        <span className="mg-queue-stage" style={{'--trip-stage-color':row.statusColor||'var(--muted)'} as CSSProperties}>
          <i aria-hidden="true"/>{row.status || 'Sem status'}
        </span>
      </button></li>)}</ul>
    </section>
    <article className="mg-file" aria-label={'Ficha da viagem '+current.trip}>
      <header><h3>Viagem {current.trip}</h3><div className="mg-file-badges">
        <StatusBadge row={current} compact/>
        {current.priority&&<b className="mg-priority" data-priority={current.priority}>Prioridade {current.priority}</b>}
      </div></header>
      <div className="mg-route"><MapPin size={18}/><div><small>Rota</small><strong>{current.line || [current.origin,current.destination].filter(Boolean).join(' → ') || 'Não informada'}</strong></div></div>
      <dl><div><dt>Motorista</dt><dd>{current.driver || 'Não informado'}</dd></div>
        <div><dt>Placa do cavalo</dt><dd>{current.tractor || 'Não informada'}</dd></div>
        {(current.trailer1 || current.trailer2) && <div><dt>Carretas</dt><dd>{[current.trailer1,current.trailer2].filter(Boolean).join(' · ')}</dd></div>}
        <div><dt>Posição</dt><dd><LocationCell row={current}/></dd></div>
        <div><dt>Chegada</dt><dd><ArrivalCell row={current}/></dd></div>
      </dl>
      {planningDates&&<details className="deadline-load-details"><summary>Vencimentos da viagem</summary>
        <DeadlineLoadTable loads={planningDates.map(date=>deadlineLoad(current,date)).filter(load=>load.docs||load.volumes)}
          label={'Distribuídos por vencimento da viagem '+current.trip}
          onOpen={date=>openDocuments(current,'Vencimento '+dayLabel(date),{sliceDates:date})}/>
      </details>}
      {!!current.reasons?.length&&<div className="mg-reasons"><h4>Motivos da prioridade {current.priority}</h4><ul>{current.reasons.map((reason:string)=><li key={reason}>{reason}</li>)}</ul></div>}
      <TripDocumentSignals row={current} open={(label,slice)=>openDocuments(current,label,slice)}/>
      <footer><button className="mg-open" onClick={()=>openTrip(current.trip)}>Abrir viagem <ArrowUpRight size={15}/></button>
      <button disabled={!current.docs} onClick={()=>openDocuments(current,'Documentos',{})}>{number(current.docs??0)} documentos</button></footer>
    </article>
  </div>;
}
