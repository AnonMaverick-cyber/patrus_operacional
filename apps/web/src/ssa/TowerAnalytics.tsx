import {ChartPanel} from './ChartPanel';
import type {CSSProperties, ReactNode} from 'react';
import {AlertTriangle, Box, CalendarClock, ChevronDown, FileText, Layers, Truck} from 'lucide-react';
import {number} from '../api';
import {dateColumns, offsetDay, planningDays, shortDay, type DateColumn} from './tower-dates';
import {metricValue, statusIcons, towerMetrics, towerModuleNames, type TowerModule, type TowerSettings} from './TowerVisuals';
import type {Row} from './common';

export type DeadlineSlice = Record<string,string>;
type OpenDocuments = (label:string, slice?:DeadlineSlice, mode?:string)=>void;
const metricIcons: Record<string,typeof FileText> = {
 trips:Truck,criticalTrips:AlertTriangle,tractor:Truck,trailer1:Truck,trailer2:Truck,trailers:Layers,
 volumes:Box,totalGeneral:Layers,overdue:AlertTriangle,today:CalendarClock,tomorrow:CalendarClock,
};

const deadlineMetrics=['overdue','today','tomorrow'];

export function TowerDeadlines({data,settings,open}:{data?:Row;settings:TowerSettings;open:OpenDocuments}) {
 const days=planningDays(data?.day||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia'}).format(new Date()));
 const weekendPlanning=days.length===3;
 const visible=[
  {key:'overdue',label:towerMetrics.overdue.label,value:data?metricValue('overdue',data.totals):0,date:''},
  ...days.map(({offset,label,date})=>{
   const key=offset===0?'today':offset===1?'tomorrow':'monday';
   return {key,label:weekendPlanning?label+' '+shortDay(date):towerMetrics[key].label,
    value:data?.totals.byDate?.[date]?.docs||0,date};
  }),
 ].filter(({key,value})=>(weekendPlanning&&key!=='overdue')||(settings.metrics.includes(key)&&(!data||!settings.hideZeroMetrics||value>0)));
 if(!visible.length)return null;
 const peak=Math.max(1,...visible.map(entry=>entry.value));
 return <section className="tower-due-panel" aria-busy={!data}>
  <h2>Documentos por prazo</h2>
  <div className="tower-due-bars">{visible.map(({key,label,value,date:day})=>
   <button type="button" key={key} disabled={!value} onClick={()=>
    open(label,key==='overdue'?{bucket:'overdue'}:{sliceFrom:day,sliceTo:day},'docs')}>
    <span>{label}</span><strong>{data?number(value):'—'}</strong>
    <i aria-hidden="true"><i style={{width:(100*value/peak)+'%'}}/></i>
   </button>)}</div>
 </section>;
}

export function TowerCriticality({data}:{data?:Row}) {
 const trips=data?.totals.trips??0;
 const critical=data?.totals.criticalTrips??0;
 const percent=trips?Math.round(100*critical/trips):0;
 return <section className="tower-risk-panel" aria-busy={!data}>
  <h2>Criticidade das viagens</h2>
  <div className="tower-risk-body">
   <div className="tower-risk-ring" style={{'--critical-angle':(trips?360*critical/trips:0)+'deg'} as CSSProperties}>
    <div><strong>{data?number(trips):'—'}</strong><span>viagens</span></div>
   </div>
   <dl><div><dt>Críticas</dt><dd>{data?number(critical):'—'}</dd></div>
    <div><dt>Sem criticidade</dt><dd>{data?number(trips-critical):'—'}</dd></div></dl>
  </div>
  <p>{!data?'Carregando viagens…':trips?percent+'% das viagens da consulta são críticas.':'Nenhuma viagem nesta consulta.'}</p>
 </section>;
}

export function TowerMetrics({data,settings,unitLabel}:{data:Row;settings:TowerSettings;unitLabel:string}) {
 return <section className="tower-kpis" aria-label="Indicadores gerais">
  {settings.metrics.filter(key=>!deadlineMetrics.includes(key)).map(key=>{
   const definition=towerMetrics[key],value=metricValue(key,data.totals);
   if(!definition||(settings.hideZeroMetrics&&value===0))return null;
   const Icon=metricIcons[key]||FileText;
   return <article key={key} className={'tower-kpi kpi-'+key} title={key==='totalGeneral'?unitLabel:definition.hint}>
    <span className="tower-kpi-icon"><Icon size={16} aria-hidden="true"/></span>
    <div><span>{definition.label}</span><strong>{number(value)}</strong></div>
   </article>;
  })}
 </section>;
}

export function TowerStatusFilters({data,settings,selected,toggle,compact=false}:{data:Row;settings:TowerSettings;selected:(id:string)=>boolean;toggle:(id:string)=>void;compact?:boolean}) {
 return <div className={compact?'tower-status-chips':'tower-status-list'}>
  {settings.indicators.map(key=>{
   const status=data.statusOptions.find((entry:Row)=>entry.key===key);
   const count=(compact?data.facetCounts?.[key]:data.counts[key])??0;
   if(!status||((settings.hideZero||compact)&&!count&&!selected(key)))return null;
   const Icon=statusIcons[status.icon]||FileText;
   return <button type="button" key={key} style={{'--status-color':status.color} as CSSProperties}
    className="tower-status-filter" aria-pressed={selected(key)} title={status.label+' · '+status.rule} onClick={()=>toggle(key)}>
    <Icon size={14} aria-hidden="true"/><span>{status.label}</span><strong>{number(count)}</strong>
   </button>;
  })}
 </div>;
}

function DeadlineChart({data,dates,open}:{data:Row;dates:DateColumn[];open:OpenDocuments}) {
 const points=[
  {id:'overdue',label:'Vencidos',tone:'past',value:metricValue('overdue',data.totals),slice:{bucket:'overdue'} as DeadlineSlice},
  ...dates.filter(d=>d.days[0]>=data.day).map(d=>({
   ...d,tone:d.tone||'future',value:d.days.reduce((sum,day)=>sum+Number(data.totals.byDate?.[day]?.docs||0),0),
   slice:{sliceDates:d.days.join(',')} as DeadlineSlice,
  })),
 ];
 const max=Math.max(1,...points.map(p=>p.value));
 const power=10**Math.floor(Math.log10(max));
 const step=Math.ceil(max/(2*power))*power;
 const ceiling=2*step;
 const ticks=[ceiling,step,0];
 return <ChartPanel className="tower-chart">
  <div className="tower-chart-axis" aria-hidden="true">{ticks.map((value,i)=><span key={i}>{number(value)}</span>)}</div>
  <div className="tower-chart-scroll" tabIndex={0} role="region" aria-label="Gráfico de documentos por vencimento">
   <div className="tower-chart-plot" style={{'--point-count':points.length} as CSSProperties}>
    {points.map(point=><button key={point.id} type="button" className={'tower-bar tone-'+point.tone}
     style={{'--bar-size':(point.value/ceiling*100)+'%'} as CSSProperties}
     onClick={()=>open(point.label,point.slice,'docs')}>
     <span className="tower-bar-label">{point.label}</span>
     <span className="tower-bar-track"><span className="tower-bar-fill"><b>{number(point.value)}</b></span><span className="tower-sr-only"> documentos</span></span>
     <span className="tower-bar-tooltip" aria-hidden="true">{point.label} · {number(point.value)} documentos</span>
    </button>)}
   </div>
  </div>
 </ChartPanel>;
}

function DeadlineSummary({data,period,specific,unitLabel,open}:{data:Row;period:string;specific:string[];unitLabel:string;open:OpenDocuments}) {
 const tomorrow=offsetDay(data.day,1),later=offsetDay(data.day,2);
 const {from,to}=data.window;
 const included=new Set(specific);
 let upcoming=0,outside=0;
 for(const [day,counts] of Object.entries(data.totals.byDate||{}) as [string,Row][]) {
  if(day<later)continue;
  if(period==='all'||(period==='specific'?included.has(day):day>=from&&day<=to))upcoming+=counts.docs||0;
  else outside+=counts.docs||0;
 }
 const upcomingSlice:DeadlineSlice=period==='all'?{sliceFrom:later}:period==='specific'
  ?{sliceFrom:later,sliceDates:specific.join(',')}:{sliceFrom:from>later?from:later,sliceTo:to};
 const outsideSlice:DeadlineSlice=period==='specific'
  ?{sliceFrom:later,exceptDates:specific.join(',')}:{sliceFrom:later,outsideFrom:from,outsideTo:to};
 const entries=[
  {label:'Total Geral',value:data.totals.totalGeneral,tone:'total',slice:{},mode:data.unit},
  {label:'Vencidos',value:metricValue('overdue',data.totals),tone:'past',slice:{bucket:'overdue'}},
  {label:'Vencem hoje',value:metricValue('today',data.totals),tone:'today',slice:{sliceFrom:data.day,sliceTo:data.day}},
  {label:'Vencem amanhã',value:metricValue('tomorrow',data.totals),tone:'tomorrow',slice:{sliceFrom:tomorrow,sliceTo:tomorrow}},
  {label:'Próximos vencimentos',value:upcoming,tone:'future',slice:upcomingSlice},
  {label:'Fora do horizonte',value:outside,tone:'neutral',slice:outsideSlice,unavailable:period==='all'},
  {label:'Sem prazo informado',value:data.totals.buckets?.none?.docs||0,tone:'neutral',slice:{bucket:'none'}},
 ];
 return <div className="tower-deadline-summary">{entries.map(entry=><button type="button" key={entry.label}
  className={'tone-'+entry.tone} disabled={entry.unavailable||entry.value===0}
  onClick={()=>open(entry.label,entry.slice as DeadlineSlice,entry.mode||'docs')}>
  <span>{entry.label}{entry.tone==='total'&&<small>{unitLabel}</small>}</span><strong>{number(entry.value)}</strong>
 </button>)}</div>;
}

export function TowerAnalytics({data,settings,period,specific,unitLabel,open,collapse}:{data:Row;settings:TowerSettings;period:string;specific:string[];unitLabel:string;open:OpenDocuments;collapse:(id:TowerModule)=>void}) {
 const visible=settings.modules.filter((id):id is Exclude<TowerModule,'status'>=>id!=='status'&&!settings.hiddenModules.includes(id));
 if(!visible.length)return null;
 const dates=dateColumns(data,period,{...settings,hideEmptyDates:false},specific,'docs');
 const content:Record<Exclude<TowerModule,'status'>,()=>ReactNode>={
  chart:()=> <DeadlineChart data={data} dates={dates} open={open}/>,
  summary:()=> <DeadlineSummary data={data} period={period} specific={specific} unitLabel={unitLabel} open={open}/>,
 };
 return <section className="tower-analytics" aria-label="Acompanhamento analítico"
  style={{'--module-columns':visible.map(id=>id==='summary'?'minmax(0,.8fr)':'minmax(0,1.15fr)').join(' ')} as CSSProperties}>
  {visible.map(id=>{
   const expanded=!settings.collapsedModules.includes(id);
   return <article className={'tower-module tower-module-'+id} key={id}>
    <button type="button" className="tower-module-heading" aria-expanded={expanded} onClick={()=>collapse(id)}>
     <strong>{towerModuleNames[id]}</strong>{id==='chart'&&<small>Documentos</small>}<ChevronDown size={15} aria-hidden="true"/>
    </button>
    {expanded&&content[id]()}
   </article>;
  })}
 </section>;
}
