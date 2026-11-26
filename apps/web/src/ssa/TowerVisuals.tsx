import type {CSSProperties} from 'react';
import {List,AlertTriangle,ArrowLeftRight,MapPin,Warehouse,CalendarClock,Truck,PackageOpen,ClipboardCheck,ClipboardList,PackageCheck,CircleCheck,Flag,CircleHelp,FileText} from 'lucide-react';
import {stamp,type Row} from './common';
import {number} from '../api';
export const statusIcons:Record<string,typeof Truck>={List,AlertTriangle,ArrowLeftRight,MapPin,Warehouse,CalendarClock,Truck,PackageOpen,ClipboardCheck,ClipboardList,PackageCheck,CircleCheck,Flag,CircleHelp,FileText};
export function StatusBadge({row,compact=false}:{row:Row;compact?:boolean}){const Icon=statusIcons[row.statusIcon]||FileText;return <span className="tower-status" style={{'--status-color':row.statusColor||'#64748B'} as CSSProperties} title={row.stage?'Etapa confirmada no Portal Operacional':(row.sourceStatuses||[]).join(' · ')}><Icon size={13}/>{row.status||'Sem status'}{!compact&&row.reconciliationLabel&&<small className={'tower-reconciliation-tag '+row.reconciliation}>{row.reconciliationLabel}</small>}</span>;}
export function LocationCell({row}:{row:Row}){
 const Icon=row.trackingConflict?AlertTriangle:row.presenceAtUnit?Warehouse:row.statusKey==='distribution'?PackageCheck:MapPin;
 const source=row.locationSource==='BENNER'?'Benner':row.locationSource==='PORTAL'?'Evento local':row.locationSource==='APISUL'?'Apisul':row.locationSource==='HISTÓRICO'?'Última posição conhecida':null;
 return <span className={'tower-location'+(row.trackingConflict?' conflict':'')+(row.presenceAtUnit?' present':'')} title={source?'Fonte: '+source:undefined}>
  <Icon size={15}/><span><strong>{row.location||'Informação indisponível'}</strong>{row.trackingRequired&&row.reconciliation!=='monitored'&&row.reconciliation!=='manual'?<small>{row.observedAt?'Dados desatualizados ou posição sem confirmação':'Sem posição conciliada'}</small>:source&&<small>Fonte: {source}</small>}</span>
 </span>;
}
export function ArrivalCell({row}:{row:Row}){
 if(row.arrivalLabel)return <span className={'tower-arrival-label'+(row.presenceAtUnit?' arrived':'')}>{row.arrivalLabel}{row.statusKey==='distribution'&&<small>Chegada em SSA: Não</small>}</span>;
 if(!row.eta)return <span className="tower-muted">Sem previsão</span>;
 return <span className="tower-arrival-value">{row.etaScope==='destination'?stamp(row.eta):'Parada: '+stamp(row.eta)}<small>{row.etaScope==='destination'?'Destino final':row.etaScope==='next_stop'?'Próxima parada':'Destino a confirmar'}</small></span>;
}
export function FinalDistanceCell({row}:{row:Row}){
 if(row.statusKey!=='transfer')return <span className="tower-muted">—</span>;
 if(row.distanceScope!=='destination'||row.distanceKm==null)
  return <span className="tower-muted" title="Distância até SSA indisponível">—</span>;
 return <span className="tower-final-distance">{number(row.distanceKm)} km
  {row.reconciliation==='stale'&&<small>Última captura</small>}
 </span>;
}
export const towerMetrics:Record<string,{label:string;hint?:string}>={
 trips:{label:'Total de viagens'},criticalTrips:{label:'Viagens críticas'},tractor:{label:'Cavalos',hint:'Conta vínculos de cavalos nas viagens.'},
 trailer1:{label:'Carretas 1'},trailer2:{label:'Carretas 2'},trailers:{label:'Total de carretas',hint:'Soma os vínculos das carretas 1 e 2.'},totalGeneral:{label:'Total Geral'},uniqueTractors:{label:'Cavalos únicos'},uniqueTrailers:{label:'Carretas únicas'},uniqueVehicles:{label:'Veículos únicos'},vehicleLinks:{label:'Vínculos de veículos'},
 volumes:{label:'Volumes'},docs:{label:'Documentos'},cte:{label:'CT-es'},rps:{label:'RPS'},overdue:{label:'Documentos vencidos'},today:{label:'Vencem hoje'},tomorrow:{label:'Vencem amanhã'},emptyVehicles:{label:'Veículos vazios',hint:'Placas únicas nas operações com descarga integral confirmada ou marcação explícita da fonte.'},pendingFinalize:{label:'Finalizar viagem',hint:'Pendência explícita da fonte; não deduzida da liberação.'},
};
export function metricValue(key:string,totals:Row){return key==='trailers'?totals.trailer1+totals.trailer2:key==='overdue'?totals.buckets?.overdue?.docs||0:key==='today'?totals.buckets?.d0?.docs||0:key==='tomorrow'?totals.buckets?.d1?.docs||0:totals[key]??0;}
export const defaultColumnOrder=[
 'trip','status','priority','line','tractor','distanceKm','volumes','rps','overdue','before','dates','after','none',
 'driver','trailer1','trailer2','location','eta','docs','cte','origin','destination',
 'observedAt','weight','nextStop','arrivedAt','dock','waitMinutes','progress','actions','totalGeneral',
];
export const towerModuleNames={status:'Viagens por situação operacional',chart:'Distribuição de vencimentos',summary:'Resumo de prazos'};
export type TowerModule=keyof typeof towerModuleNames;
export type TowerSettings={
 hidden:string[];order:string[];pinned:string[];rightPinned:string[];widths:Record<string,number>;
 indicators:string[];metrics:string[];defaultStatuses:string[];hideZero:boolean;hideZeroMetrics:boolean;
 hideZeroValues:boolean;hideEmptyDates:boolean;showWeekends:boolean;showBeforeAfter:boolean;
 density:'ultra'|'compact'|'normal'|'comfortable'|'large';pageSize:number;sort:string;query:string;
 pageTotals:boolean;queryTotals:boolean;stickyFooter:boolean;refreshSeconds:number;layoutVersion:2|3|4;
 groupBy:'status'|'priority'|'branch'|'line'|'eta'|'none';dateGrouping:'day'|'week'|'month';
 showOverdue:boolean;showNoDeadline:boolean;defaultPeriod:string;mode:'analytical'|'operational'|'monitor';
 modules:TowerModule[];hiddenModules:TowerModule[];collapsedModules:TowerModule[];
};
export const defaultTowerSettings:TowerSettings={
 hidden:['weight','nextStop','arrivedAt','dock','waitMinutes','progress'],
 order:defaultColumnOrder,pinned:['trip','status'],rightPinned:['totalGeneral'],
 widths:{trip:145,status:170,line:94,driver:145,volumes:73,location:155,overdue:76,none:95,totalGeneral:102,actions:110,docs:104,rps:70,cte:70,trailer1:85,trailer2:85,tractor:78,priority:78,distanceKm:80},
 indicators:['all','transfer','scheduling','near','yard','waiting','unloading','finished','checking','distribution','pendingFinalize','empty','released','finalized','critical'],
 metrics:['trips','criticalTrips','tractor','trailer1','trailer2','trailers','volumes','docs','cte','rps','totalGeneral','overdue','today','tomorrow'],
 defaultStatuses:[],hideZero:false,hideZeroMetrics:false,hideZeroValues:true,hideEmptyDates:false,
 showWeekends:true,showBeforeAfter:false,density:'compact',pageSize:40,sort:'status',query:'',
 pageTotals:true,queryTotals:true,stickyFooter:true,refreshSeconds:60,layoutVersion:4,groupBy:'status',dateGrouping:'day',
 showOverdue:true,showNoDeadline:true,defaultPeriod:'range',mode:'analytical',modules:['status','chart','summary'],hiddenModules:[],collapsedModules:[],
};
export const builtinTowerViews=[
 {id:'operational',name:'Relação operacional',query:''},
 {id:'deadlines',name:'Controle de prazos',query:'deadlinePreset=next7&sort=priority'},
 {id:'transfer',name:'Transferências',query:'statuses=transfer&sort=distanceKm'},
 {id:'unloading',name:'Descarregamentos',query:'statuses=waiting,unloading'},
 {id:'distribution',name:'Distribuição',query:'statuses=distribution&includeDistributed=true'},
 {id:'finalization',name:'Finalização de viagens',query:'statuses=pendingFinalize,finalized'},
 {id:'mine',name:'Minha visualização',query:''},
].map(v=>({...v,settings:{...defaultTowerSettings,query:v.query}}));
export const legacyTowerViews=[
 {id:'overview',name:'Visão geral',query:''},
 {id:'critical',name:'Viagens críticas',query:'critical=true'},
 {id:'appointments',name:'Agendamentos',query:'statuses=scheduling'},
 {id:'checking',name:'Conferência',query:'statuses=finished,checking'},
 {id:'yard',name:'Controle de pátio',query:'statuses=yard'},
].map(v=>({...v,settings:{...defaultTowerSettings,query:v.query}}));
