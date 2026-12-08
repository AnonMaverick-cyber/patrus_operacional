import type {Settings} from './settings';
import {hasStartedPortalUnload} from './tower-domain';

const colors:Record<string,string>={waiting:'#FFB454',unloading:'#FF8500',transfer:'#34D399',distribution:'#818CF8',finished:'#C4B5FD',checking:'#93C5FD'};
const stageLabels:Record<string,string>={arrived:'Aguardando descarga',assigned:'Doca atribuída',positioned:'Posicionada',unloading:'Em descarga',paused:'Descarga pausada',finished:'Descarga concluída',checking:'Em conferência'};
const numeric=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:0;

// Explicit projection: this endpoint is also used by the restricted MONITOR role.
// Never forward document payloads, people, coordinates or free-form supervisor notes.
export function presentTelevision(d:any,settings:Settings,input:{docks:any[];baselines:any[];history:any[];appointments:any[];production:any}){
 const selected=(keys:string[])=>keys.flatMap(key=>{
   const m=d.metrics.find((m:any)=>m.key===key);
   return m?[{key:m.key,label:m.label,value:numeric(m.value),unit:m.unit}]:[];
 });
 const fleet=(d.fleet.tableItems||[]).map((r:any)=>({
   trip:r.trip,trailer1:r.trailer1||null,trailer2:r.trailer2||null,line:r.line||null,
   status:r.status,statusKey:r.statusKey,priority:r.priority,docs:numeric(r.docs),volumes:numeric(r.volumes),
   overdue:numeric(r.buckets?.overdue?.docs),today:numeric(r.buckets?.d0?.docs),tomorrow:numeric(r.buckets?.d1?.docs),
   location:r.location||null,distanceKm:r.distanceScope==='destination'?r.distanceKm??null:r.lastReportedArrival?.distanceKm??null,
   eta:r.etaScope==='destination'?r.eta||null:r.lastReportedArrival?.eta||null,historicalArrival:!!r.lastReportedArrival,observedAt:r.observedAt||null,gpsStale:!!r.gpsStale,
   trackingLabel:r.lastReportedArrival?'Última captura conhecida':r.reconciliation==='manual'?'Posição manual':r.reconciliation==='conflict'?'Conflito de rastreamento':r.gpsStale?'GPS sem atualização':'GPS atualizado',
   reasons:[...(r.override?['Prioridade ajustada pela supervisão']:[]),...(r.risk===true?['Risco de perder prazo ou agendamento']:[]),
     ...(r.buckets?.overdue?.docs?[`${r.buckets.overdue.docs} documentos vencidos`]:[]),
     ...(r.buckets?.d0?.docs?[`${r.buckets.d0.docs} documentos vencem hoje`]:[]),
     ...(r.buckets?.d1?.docs?[`${r.buckets.d1.docs} documentos vencem amanhã`]:[]),
     ...(r.critical?['Ocorrência crítica']:[]),...(r.scheduled&&+new Date(r.scheduled)-Date.now()<86400000?['Janela de agendamento próxima']:[]),
     ...(r.waitMinutes>settings.waitMinutes?['Espera no pátio acima do limite']:[])]
 }));
 const stages:{key:string;label:string;value:number;color:string}[]=[];
 for(const r of fleet){const s=stages.find(s=>s.key===r.statusKey);if(s)s.value++;else stages.push({key:r.statusKey,label:r.status,value:1,color:colors[r.statusKey]||'#94A3B8'});}
 const deadlines=(d.charts.find((c:any)=>c.title==='Documentos por prazo')?.rows||[]).map((r:any)=>({
   key:r.label,label:r.label,value:numeric(r.value),color:['Vencidos','Hoje','Amanhã'].includes(r.label)?'#E60035':'#FF8500'
 })).sort((a:any,b:any)=>{
   const rank=(s:string)=>s==='Vencidos'?-1:s==='Hoje'?0:s==='Amanhã'?1:s.startsWith('D+')?Number(s.slice(2)):s==='Após o horizonte'?999:1000;
   return rank(a.label)-rank(b.label);
 });
 const baselines=new Map(input.baselines.map(r=>[r.trip,r]));
 const local=new Map(input.docks.map(r=>[r.trip,r]));
 const portalUnloads=input.docks.filter(row=>hasStartedPortalUnload(row.status,row.startedAt,row.finishedAt)).length;
 const unloads=fleet.filter((r:any)=>local.has(r.trip)||['transfer','waiting','unloading'].includes(r.statusKey)&&baselines.has(r.trip)).map((r:any)=>{
   const u=local.get(r.trip),p=baselines.get(r.trip),expected=numeric(p?p.initial:u.expected),confirmed=numeric(p?p.conciliated:u.confirmed);
   return {trip:r.trip,trailer1:r.trailer1,dock:u?.dock||null,status:u?stageLabels[u.status]||u.status:r.status,
     expected,confirmed,remaining:Math.max(0,expected-confirmed),
     unknown:numeric(p?.unknown),transferred:numeric(p?.transferred),
     progress:expected>0?100*confirmed/expected:null,updatedAt:p?.updatedAt||u?.updatedAt||null,
     source:p?'Conciliação Benner':'Conferência registrada'};
 });
 const history=input.history.slice().reverse().map(r=>{
   const get=(key:string)=>{const v=Array.isArray(r.metrics)?r.metrics.find((m:any)=>m.key===key)?.value:null;return typeof v==='number'&&Number.isFinite(v)?v:null;};
   return {day:r.day,documents:get('open'),volumes:get('v_ssa'),overdue:get('overdue')};
 });
 const arrivals=fleet.filter((r:any)=>r.statusKey==='transfer');
 const priorities=fleet.filter((r:any)=>['P0','P1','P2'].includes(r.priority)).sort((a:any,b:any)=>a.priority.localeCompare(b.priority)||b.overdue-a.overdue||a.trip.localeCompare(b.trip));
 const production=input.production;
 const durationMissing=production.completed?'Sem duração válida':'Sem conclusão registrada';
 const sections=[
   {id:'summary',title:'Resumo geral',scope:'Documentos em aberto na base publicada · viagens da operação SSA.',rows:selected(['open','volumes','cte','rps'])},
   {id:'tower',title:'Torre de controle',scope:'Todas as viagens elegíveis, organizadas por etapa operacional.',rows:fleet.map((r:any)=>({label:r.trip,value:r.status+' · '+r.docs+' documentos · '+r.volumes+' volumes'}))},
   {id:'tracking',title:'Carretas em transferência',scope:'Previsão e distância até SSA · GPS não confirma chegada física.',rows:arrivals.map((r:any)=>({label:r.trip,value:r.location||'Sem posição conciliada'}))},
   {id:'docks',title:'Docas e descargas',scope:'Progresso comprovado por conferência ou conciliação de documentos.',rows:unloads.map((u:any)=>({label:u.trip,value:u.progress==null?'Sem volumes iniciais válidos':Math.round(u.progress)+'%'}))},
   {id:'deadlines',title:'Vencimentos',scope:'Documentos em aberto · prazo atualizado · horário de Salvador.',rows:selected(['overdue','today','tomorrow','noDeadline'])},
   {id:'appointments',title:'Agendamentos',scope:'Janelas confirmadas a partir de hoje · sem dados pessoais ou fiscais.',rows:input.appointments.map(r=>({label:r.label,value:r.value,unit:'agendamentos'}))},
   {id:'priorities',title:'Fila de prioridades',scope:'Criticidade homologada · a justificativa acompanha cada viagem.',rows:priorities.map((r:any)=>({label:r.priority+' · '+r.trip,value:r.docs+' documentos · '+r.volumes+' volumes'}))},
   {id:'productivity',title:'Produtividade de hoje',scope:'Dia operacional de Salvador · tempos calculados nas descargas finalizadas no portal.',rows:[
     {label:'Carretas finalizadas no Benner',value:production.finalizedTrips??'Sem base do dia',unit:'viagens distintas · primeira referência com finalização'},
     {label:'Volumes conferidos nas descargas concluídas',value:production.volumes,unit:'volumes'},
     {label:'Ritmo de descarga',value:production.activeHours&&production.activeHours>0?Math.round(production.volumes/production.activeHours):durationMissing,unit:production.activeHours&&production.activeHours>0?'volumes/h':''},
     {label:'Tempo médio de descarga',value:production.unloadMinutes??durationMissing,unit:production.unloadMinutes==null?'':'min'},
     {label:'Tempo médio no pátio',value:production.yardMinutes??durationMissing,unit:production.yardMinutes==null?'':'min'},
     {label:'Conciliação integral na Benner hoje',value:production.reconciledTrips??'Indisponível',unit:'viagens com todos os volumes conciliados'},
     {label:'Descargas iniciadas no portal',value:portalUnloads,unit:'em andamento ou pausadas'},
   ]},
 ];
 const configured=settings.tvPanels.map(id=>sections.find(s=>s.id===id)!);
 const visible=settings.tvHideEmpty?configured.filter(s=>s.id==='summary'||s.id==='productivity'||s.id==='deadlines'||s.rows.length):configured;
 return {day:d.day,referenceAt:d.referenceAt,updatedAt:d.updatedAt,stale:d.stale,lastSync:d.lastSync,trackingStale:!!d.trackingStale,
   seconds:settings.tvSeconds,panelSeconds:settings.tvPanelSeconds,includeDistributed:settings.tvIncludeDistributed,
   metrics:[{key:'trips',label:'Total de viagens',value:fleet.length,unit:'viagens'},...selected(['trip_waiting']),
    {key:'trip_unloading',label:'Descargas iniciadas no portal',value:portalUnloads,unit:'viagens'},
    ...selected(['trip_transfer','open','overdue','today','tomorrow'])],
   sections:visible.length?visible:[sections[0]],fleet,arrivals,priorities,unloads,
   charts:{stages,deadlines,history,appointments:input.appointments.map(r=>({key:r.label,label:r.label,value:r.value,color:'#FF8500'}))}};
}
