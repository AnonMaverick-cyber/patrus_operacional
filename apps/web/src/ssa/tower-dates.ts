import type {Row} from './common';
import type {TowerSettings} from './TowerVisuals';

export const operationalDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const offsetDay=(day:string,offset:number)=>new Date(Date.parse(day+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
export const weekday=(day:string)=>new Date(day+'T12:00:00Z').getUTCDay();
export const shortDay=(day:string)=>day.split('-').slice(1).reverse().join('/');
export function planningDays(day:string){
 const dayOfWeek=weekday(day);
 const offsets=dayOfWeek===5?[0,1,3]:dayOfWeek===6?[0,1,2]:[0,1];
 const labels=dayOfWeek===5?['Sexta-feira','Sábado','Segunda-feira']:
  dayOfWeek===6?['Sábado','Domingo','Segunda-feira']:['Hoje','Amanhã'];
 return offsets.map((offset,index)=>({
  date:offsetDay(day,offset),offset,
  label:labels[index],
 }));
}
const isDay=(day:string)=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&offsetDay(day,0)===day;
export const specificDays=(value:string|null)=>[...new Set((value||'').split(',').filter(isDay))].sort();
export const presets=[
 ['range','Hoje + horizonte'],['today','Hoje'],['tomorrow','Amanhã'],['todayTomorrow','Hoje e amanhã'],
 ...[3,5,7,15,30].map(days=>['next'+days,'Próximos '+days+' dias']),
 ['specific','Datas específicas'],['custom','Intervalo personalizado'],['all','Todas as datas'],
];

export function rangeForPreset(preset:string,day=operationalDay()):[string,string]|undefined{
 if(preset==='overdue')return[offsetDay(day,-7),offsetDay(day,-1)];
 if(preset==='today')return[day,day];
 if(preset==='tomorrow')return[offsetDay(day,1),offsetDay(day,1)];
 if(preset==='todayTomorrow')return[day,offsetDay(day,1)];
 if(/^next(3|5|7|15|30)$/.test(preset))return[day,offsetDay(day,Number(preset.slice(4))-1)];
 const monday=offsetDay(day,-(weekday(day)+6)%7);
 if(preset==='week')return[monday,offsetDay(monday,6)];
 if(preset==='nextWeek')return[offsetDay(monday,7),offsetDay(monday,13)];
 if(preset==='month')return[day.slice(0,8)+'01',offsetDay(day.slice(0,8)+'01',32).slice(0,8)+'01'].map((v,i)=>i?offsetDay(v,-1):v) as [string,string];
}

export type DateColumn={id:string;label:string;days:string[];tone?:'today'|'tomorrow'|'past'};
const measures:Record<string,string>={docs:'docs',volumes:'volumes',cte:'cte',rps:'rps',scheduled:'appointments',critical:'criticalDocs'};

export function dateColumns(data:Row,period:string,settings:TowerSettings,specific:string[],unit:string){
 const days:string[]=period==='specific'?specific:period==='all'
  ?[...new Set([data.day,offsetDay(data.day,1),...Object.keys(data.totals.byDate||{})])].sort()
  :data.window.dates.map((d:Row)=>d.key);
 const result=new Map<string,DateColumn>(),tomorrow=offsetDay(data.day,1);
 for(const day of days){
  if(!settings.showOverdue&&day<data.day)continue;
  if(!settings.showWeekends&&[0,6].includes(weekday(day)))continue;
  if(settings.hideEmptyDates&&!data.totals.byDate?.[day]?.[measures[unit]||'docs'])continue;
  const tone=day===tomorrow?'tomorrow':day===data.day?'today':day<data.day?'past':undefined;
  const grouping=settings.dateGrouping;
  let id=day,label=tone==='today'?'Hoje '+shortDay(day):tone==='tomorrow'?'Amanhã '+shortDay(day):shortDay(day);
  if(tone!=='today'&&tone!=='tomorrow'){
   if(grouping==='week'&&(tone!=='past'||period==='all')){
    const monday=offsetDay(day,-(weekday(day)+6)%7);
    id=(tone==='past'?'past:':'')+'week:'+monday;label='Sem. '+shortDay(monday);
   }
   if(grouping==='month'&&(tone!=='past'||period==='all')){
    id=(tone==='past'?'past:':'')+'month:'+day.slice(0,7);label=day.slice(0,7).split('-').reverse().join('/');
   }
  }
  const column=result.get(id)||{id,label,days:[],tone};
  column.days.push(day);result.set(id,column);
 }
 return [...result.values()].sort((a,b)=>a.days[0].localeCompare(b.days[0]));
}

export function dateValue(row:Row,id:string,unit:string,day:string,days:string[]=[]){
 const field=measures[unit]||'docs';
 if(id==='overdue')return Number(row.buckets?.overdue?.[field]||0);
 if(days.length)return days.reduce((sum,date)=>sum+Number(row.byDate?.[date]?.[field]||0),0);
 if(id==='none')return Number(row.buckets?.none?.[field]||0);
 if(id===day)return Number(row.byDate?.[day]?.[field]||0);
 return Number(row.matrix?.[id]||0);
}
