import {BadRequestException} from '@nestjs/common';
import {bahiaDay,checkedDay} from './deadlines';

export const normalizeStatus=(v:unknown)=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export type StatusDefinition={key:string;label:string;color:string;icon:string;kind:'status'|'facet';rule:string};
export const towerStatuses:StatusDefinition[]=[
 {key:'all',label:'Todas',color:'#64748B',icon:'List',kind:'facet',rule:'Todas as viagens da consulta.'},
 {key:'critical',label:'Críticas',color:'#E60036',icon:'AlertTriangle',kind:'facet',rule:'Prioridade P0 ou P1, independente do status.'},
 {key:'transfer',label:'Em transferência',color:'#2563EB',icon:'ArrowLeftRight',kind:'status',rule:'Transferência informada pela fonte.'},
 {key:'near',label:'Próximas da filial',color:'#0284C7',icon:'MapPin',kind:'facet',rule:'Até 80 km do destino SSA, posição GPS recente e conciliada; não vale para parada intermediária.'},
 {key:'yard',label:'No pátio',color:'#0D9488',icon:'Warehouse',kind:'facet',rule:'Chegada local confirmada, ainda não liberada.'},
 {key:'scheduling',label:'Aguardando agendamento',color:'#7C3AED',icon:'CalendarClock',kind:'status',rule:'Marcação explícita da fonte; não significa horário confirmado.'},
 {key:'waiting',label:'Aguardando descarregamento',color:'#CA8A04',icon:'Truck',kind:'status',rule:'Etapa local de espera/posicionamento ou status explícito da base.'},
 {key:'unloading',label:'Em descarregamento',color:'#EA580C',icon:'PackageOpen',kind:'status',rule:'Descarga local iniciada/pausada ou status explícito da base.'},
 {key:'finished',label:'Aguardando conferência',color:'#DB2777',icon:'ClipboardCheck',kind:'status',rule:'Descarga concluída; conferência ainda não iniciada.'},
 {key:'checking',label:'Em conferência',color:'#4F46E5',icon:'ClipboardList',kind:'status',rule:'Conferência iniciada no portal ou status explícito da fonte.'},
 {key:'distribution',label:'Distribuído',color:'#7C3AED',icon:'PackageCheck',kind:'status',rule:'Carga distribuída em outra filial, com viagem destinada à unidade.'},
 {key:'pendingFinalize',label:'Finalizar viagem',color:'#B45309',icon:'Flag',kind:'status',rule:'Ação pendente explicitamente informada na fonte.'},
 {key:'empty',label:'Truck ou baú vazio',color:'#64748B',icon:'Truck',kind:'facet',rule:'Descarga física confirmada integralmente ou marcação explícita de veículo vazio.'},
 {key:'released',label:'Liberado',color:'#166534',icon:'CircleCheck',kind:'status',rule:'Liberação local registrada ou status explícito da fonte.'},
 {key:'finalized',label:'Finalizado',color:'#475569',icon:'CircleCheck',kind:'status',rule:'Finalização explicitamente informada na fonte.'},
];
const sourceMap:Record<string,string>={
 'em transferencia':'transfer','aguardando descarregamento':'waiting','em descarregamento':'unloading',
 'aguardando conferencia':'finished','em conferencia':'checking','distribuido':'distribution',
 'aguardando agendamento':'scheduling','carreta liberada':'released','liberado':'released','liberada':'released',
 'finalizar viagem':'pendingFinalize','finalizado':'finalized','viagem finalizada':'finalized',
 'truck ou bau vazio':'sourceEmpty','vazio':'sourceEmpty',
};
const additional: Record<string, Partial<StatusDefinition>> = {
 'source:aguardando distribuicao agendada':{color:'#7C3AED',icon:'CalendarClock'},
 sourceEmpty:{label:'Truck ou baú vazio',color:'#64748B',icon:'Truck',rule:'Veículo vazio explicitamente informado na fonte.'},
 mixed:{label:'Status divergentes na base',color:'#64748B',icon:'CircleHelp',rule:'A viagem reúne documentos em situações diferentes; conferir a fonte.'},
};
export function tripStatus(row:any):StatusDefinition{
 const stage:Record<string,string>={arrived:'waiting',assigned:'waiting',positioned:'waiting',unloading:'unloading',paused:'unloading',finished:'finished',checking:'checking',released:'released'};
 const source=(row.sourceStatuses||[row.status]).filter(Boolean) as string[];
 const unique=[...new Set(source)];
 const key=stage[row.stage]||(row.unloading?'unloading':row.waiting?'waiting':row.transfer?'transfer':unique.length>1?'mixed':sourceMap[normalizeStatus(unique[0])]||'source:'+normalizeStatus(unique[0]||'Sem status'));
 const known=towerStatuses.find(s=>s.key===key);
 return known||{key,label:unique.length===1?unique[0]:row.status||'Sem status',color:'#64748B',icon:'FileText',kind:'status',rule:'Descrição original da fonte logística.',...additional[key]};
}

export function hasStartedPortalUnload(stage:unknown,startedAt:unknown,finishedAt:unknown) {
 return Boolean(startedAt&&!finishedAt&&(stage==='unloading'||stage==='paused'));
}
const statusOrder = ['waiting','unloading','transfer','distribution','finished','checking','scheduling','pendingFinalize','sourceEmpty','released','finalized'];
type OrderedTrip = { statusKey: string; distanceScope?: string; distanceKm?: number | null };

export function finalTransferDistance(row: OrderedTrip) {
  return row.statusKey === 'transfer' && row.distanceScope === 'destination'
    && typeof row.distanceKm === 'number' && Number.isFinite(row.distanceKm) && row.distanceKm >= 0
    ? row.distanceKm : null;
}

export function compareTripStatuses(a: OrderedTrip, b: OrderedTrip) {
  const rank = (status: string) => {
    const index = statusOrder.indexOf(status);
    return index < 0 ? statusOrder.length : index;
  };
  return rank(a.statusKey) - rank(b.statusKey) || a.statusKey.localeCompare(b.statusKey, 'pt-BR');
}

export function compareTransferDistance(a: OrderedTrip, b: OrderedTrip) {
  if (a.statusKey !== 'transfer' || b.statusKey !== 'transfer') return 0;
  const left = finalTransferDistance(a);
  const right = finalTransferDistance(b);
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  return left - right;
}

const localStages=new Set(['arrived','assigned','positioned','unloading','paused','finished','checking']);
const branchDisplay=(value:string)=>{
 const normalized=normalizeStatus(value);
 return normalized==='fec'||normalized.includes('feira de santana')?'FEC — Feira de Santana':value.trim();
};
export function resolveLocation(input:{eligible:boolean;unitCode:string;unitName:string;statusKey:string;stage?:string|null;currentBranch?:string|null;tracking?:any;gpsStale?:boolean;trackingConflict?:boolean;lastKnownLocation?:string|null}){
 if(!input.eligible)return {show:false,location:null,source:null,presenceAtUnit:null,distanceKm:null,distanceScope:'unknown',eta:null,arrivalLabel:null,trackingRequired:false,trackingConflict:false};
 const {unitCode,unitName,statusKey,stage}=input;
 if(stage==='released')return {show:true,location:`Liberação registrada em ${unitCode}`,source:'PORTAL',presenceAtUnit:false,distanceKm:null,distanceScope:'unknown',eta:null,arrivalLabel:'Liberação registrada',trackingRequired:false,trackingConflict:!!input.trackingConflict};
 if(localStages.has(stage||'')||['waiting','unloading'].includes(statusKey))return {
  show:true,location:`Filial ${unitCode} — ${unitName}`,source:stage?'PORTAL':'BENNER',presenceAtUnit:true,distanceKm:0,distanceScope:'destination',eta:null,arrivalLabel:'Já chegou',trackingRequired:false,trackingConflict:!!input.trackingConflict,
 };
 if(statusKey==='distribution'){
  const origin=branchDisplay(String(input.currentBranch||'').trim());
  return {show:true,location:origin?`Filial ${origin}`:'Filial de origem informada pelo Benner',source:'BENNER',presenceAtUnit:false,distanceKm:null,distanceScope:'unknown',eta:null,arrivalLabel:'Aguardando início da transferência',trackingRequired:false,trackingConflict:false};
 }
 if(statusKey==='transfer'){
  const tracking=input.tracking;
  return {show:true,location:tracking?.location||input.lastKnownLocation||'Aguardando posição do Apisul',source:'APISUL',presenceAtUnit:false,distanceKm:tracking?.distanceKm??null,distanceScope:tracking?.extra?.distanceScope||'unknown',eta:tracking?.extra?.eta||null,arrivalLabel:null,trackingRequired:true,trackingConflict:!!input.trackingConflict};
 }
 return {show:true,location:input.lastKnownLocation||null,source:input.lastKnownLocation?'HISTÓRICO':null,presenceAtUnit:null,distanceKm:null,distanceScope:'unknown',eta:null,arrivalLabel:null,trackingRequired:false,trackingConflict:!!input.trackingConflict};
}
export const dateOffset=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export function deadlineWindow(q:any,day=bahiaDay()){
 const custom=q.deadlineFrom||q.deadlineTo;
 const h=Number(q.horizon||7);
 if(!custom&&![3,7,15,30].includes(h))throw new BadRequestException('Horizonte deve ser 3, 7, 15 ou 30 dias.');
 let from=custom?checkedDay(q.deadlineFrom):day,to=custom?checkedDay(q.deadlineTo):dateOffset(day,h);
 if(custom&&(!q.deadlineFrom||!q.deadlineTo))throw new BadRequestException('Informe início e fim do período de prazos.');
 if(q.deadlinePreset==='today')from=to=day;
 if(q.deadlinePreset==='tomorrow')from=to=dateOffset(day,1);
 if(q.deadlinePreset==='overdue'){from=dateOffset(day,-7);to=dateOffset(day,-1);}
 const length=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
 if(length<1||length>366)throw new BadRequestException('Período de prazos deve ter de 1 a 366 dias.');
 const dates=Array.from({length},(_,i)=>{const date=dateOffset(from,i),offset=Math.round((Date.parse(date)-Date.parse(day))/86400000);return {key:date,label:date.split('-').reverse().join('/'),offset};});
 return {from,to,dates,horizon:[3,7,15,30].includes(h)?h:30};
}
export const measureKey=(unit:string)=>({docs:'docs',volumes:'volumes',cte:'cte',rps:'rps',scheduled:'appointments',critical:'criticalDocs'} as Record<string,string>)[unit]||'docs';
export function addMeasures(target:any,source:any){for(const k of ['docs','volumes','cte','rps','weight','appointments','criticalDocs'])target[k]=(target[k]||0)+Number(source[k]||0);return target;}
export function matrixValues(row:any,window:ReturnType<typeof deadlineWindow>,unit:string){
 const key=measureKey(unit),values:Record<string,number>={before:0,after:0,none:row.buckets?.none?.[unit]||0};
 for(const date of window.dates)values[date.key]=row.byDate?.[date.key]?.[key]||0;
 for(const [date,counts] of Object.entries(row.byDate||{}) as [string,any][]){if(date<window.from)values.before+=counts[key]||0;else if(date>window.to)values.after+=counts[key]||0;}
 values.totalGeneral=Number(row[key]||0);return values;
}
const vehicle=(v:unknown)=>String(v||'').replace(/[\s-]/g,'').toUpperCase();
export function tripTotals(rows:any[],window:ReturnType<typeof deadlineWindow>,unit:string){
 const sum:any={trips:rows.length,docs:0,volumes:0,cte:0,rps:0,weight:0,appointments:0,criticalDocs:0,buckets:{},byDate:{},matrix:{},tractor:0,trailer1:0,trailer2:0,criticalTrips:0,emptyVehicles:0,emptyTrailers:0,pendingFinalize:0,presentTrailers:0,bitrems:0,simpleCompositions:0,waitingTrailers:0,unloadingTrailers:0,checkingTrailers:0,transferTrailers:0};
 const all=new Set<string>(),tractors=new Set<string>(),trailers=new Set<string>(),presentTrailers=new Set<string>(),waitingTrailers=new Set<string>(),unloadingTrailers=new Set<string>(),checkingTrailers=new Set<string>(),transferTrailers=new Set<string>();
 for(const row of rows){
  addMeasures(sum,row);sum.criticalTrips+=['P0','P1'].includes(row.priority)?1:0;sum.pendingFinalize+=row.statusKey==='pendingFinalize'?1:0;
  if(row.presenceAtUnit){
   const composition=[row.trailer1,row.trailer2].map(vehicle).filter((plate:string,index:number,plates:string[])=>plate&&plates.indexOf(plate)===index);
   composition.forEach((plate:string)=>presentTrailers.add(plate));
   if(row.statusKey==='waiting')composition.forEach((plate:string)=>waitingTrailers.add(plate));
   if(row.statusKey==='unloading')composition.forEach((plate:string)=>unloadingTrailers.add(plate));
   if(!row.inconsistent){if(composition.length===2&&vehicle(row.tractor))sum.bitrems++;else if(composition.length===1)sum.simpleCompositions++;}
  }
  const linkedTrailers=[row.trailer1,row.trailer2].map(vehicle).filter((plate:string,index:number,plates:string[])=>plate&&plates.indexOf(plate)===index);
  if(row.statusKey==='transfer')linkedTrailers.forEach((plate:string)=>transferTrailers.add(plate));
  if(['finished','checking'].includes(row.statusKey))linkedTrailers.forEach((plate:string)=>checkingTrailers.add(plate));
  for(const key of ['tractor','trailer1','trailer2']){const p=vehicle(row[key]);if(p){sum[key]++;all.add(p);(key==='tractor'?tractors:trailers).add(p);}}
  for(const [bucket,counts] of Object.entries(row.buckets||{}) as [string,any][]){const b=sum.buckets[bucket]||={};for(const [k,v] of Object.entries(counts))b[k]=(b[k]||0)+Number(v);}
  for(const [date,counts] of Object.entries(row.byDate||{}))addMeasures(sum.byDate[date]||={},counts);
 }
 const emptyPlates=new Set(rows.filter(r=>r.emptyConfirmed).flatMap(r=>[r.tractor,r.trailer1,r.trailer2].map(vehicle).filter(Boolean)));
 const emptyTrailers=new Set(rows.filter(r=>r.emptyConfirmed).flatMap(r=>[r.trailer1,r.trailer2].map(vehicle).filter(Boolean)));
 sum.uniqueVehicles=all.size;sum.uniqueTractors=tractors.size;sum.uniqueTrailers=trailers.size;sum.vehicleLinks=sum.tractor+sum.trailer1+sum.trailer2;sum.emptyVehicles=emptyPlates.size;sum.emptyTrailers=emptyTrailers.size;sum.presentTrailers=presentTrailers.size;sum.waitingTrailers=waitingTrailers.size;sum.unloadingTrailers=unloadingTrailers.size;sum.checkingTrailers=checkingTrailers.size;sum.transferTrailers=transferTrailers.size;
 sum.matrix=matrixValues(sum,window,unit);sum.totalGeneral=sum.matrix.totalGeneral;
 return sum;
}
