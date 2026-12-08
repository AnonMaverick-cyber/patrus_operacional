import {Prisma} from '@prisma/client';
import {db} from '../db';
import {bahiaDay, checkedDay, facts, filters} from './deadlines';
import {trips} from './queries';
import {readSettings} from './settings';
import {compareTransferDistance,compareTripStatuses} from './tower-domain';
import {presentTelevision} from './tv-presenter';
const sql=Prisma.sql,root='/operacional/';
const docLabels={open:'Documentos em aberto',cte:'CT-es em aberto',rps:'RPS em aberto',overdue:'Documentos vencidos',today:'Vencem hoje',tomorrow:'Vencem amanhã',next3:'Vencem nos próximos 3 dias',next7:'Vencem nos próximos 7 dias',noDeadline:'Sem previsão',changed:'Previsão alterada',occurrence:'Com ocorrência',scheduling:'A conferir agendamento',missing:'Ausentes da última base'};
const volumeLabels={ssa:'Em SSA segundo a base',transfer:'Em transferência',otherBranch:'Em outras filiais',waiting:'Aguardando descarga',unloading:'Em descarregamento',distribution:'Aguardando distribuição',scheduled:'Com agendamento confirmado',overdue:'Volumes vencidos',tomorrow:'Volumes que vencem amanhã'};
const tripLabels={transfer:'Viagens em transferência',etaToday:'Chegada prevista hoje',etaTomorrow:'Chegada prevista amanhã',yard:'No pátio',waiting:'Aguardando descarga',unloading:'Em descarregamento',check:'Aguardando conferência',released:'Liberadas',risk:'Com risco de atraso'};
function measures(labels:Record<string,string>,unit:string,values:Record<string,number>,page:string,prefix=''){
 return Object.entries(labels).map(([k,label])=>({key:prefix+k,label,value:Number(values[prefix+k]||0),unit,path:root+page+'?filter='+k}));
}
export async function dashboard(branch:string,includeDistributed=false,requestSettings?:ReturnType<typeof readSettings>){
 const settingsForRequest=requestSettings??readSettings(branch);
 const day=bahiaDay(),prefix=facts(branch,day,7);
 const counts=Object.keys(docLabels).map(k=>k==='missing'
   ?sql`(SELECT count(*)::int FROM facts WHERE missing OR historical_only) AS ${Prisma.raw('"'+k+'"')}`
   :sql`count(*) FILTER (WHERE ${filters[k]})::int AS ${Prisma.raw('"'+k+'"')}`);
 const sums=Object.keys(volumeLabels).map(k=>sql`coalesce(sum(volumes) FILTER (WHERE ${filters[k]}),0)::float8 AS ${Prisma.raw('"v_'+k+'"')}`);
 const [[vals],[source],fleet,distributedFleet,groups,[docks],appointments,settings,last,history,shifts,[discrepancy]]=await Promise.all([
   db.$queryRaw<any[]>(sql`${prefix} SELECT ${Prisma.join([...counts,...sums])},coalesce(sum(volumes),0)::float8 AS all_volumes FROM facts WHERE NOT delivered AND NOT missing AND NOT historical_only`),
   db.$queryRaw<any[]>`SELECT reference_at AS "referenceAt",published_at AS "updatedAt" FROM data_import_batches WHERE branch_id=${branch}::uuid AND status='PUBLISHED' AND mode<>'historical' ORDER BY reference_at DESC,published_at DESC LIMIT 1`,
    trips(branch,includeDistributed?{includeDistributed:'true',distributedOrigin:'all'}:{},true,settingsForRequest),
    trips(branch,{pageSize:1,includeDistributed:'true',distributedOrigin:'all',statuses:'distribution'},false,settingsForRequest),
   db.$queryRaw<any[]>(sql`${prefix} SELECT branch,status,bucket,count(*)::int n,sum(volumes)::float8 volumes,grouping(branch,status,bucket) g FROM facts WHERE NOT delivered AND NOT missing AND NOT historical_only GROUP BY GROUPING SETS ((branch),(status),(bucket)) ORDER BY n DESC`),
   db.$queryRaw<any[]>`SELECT count(*) FILTER(WHERE u.trip IS NULL AND r.id IS NULL AND d.status='available')::int free,count(*) FILTER(WHERE u.trip IS NOT NULL)::int occupied FROM ssa_docks d LEFT JOIN ssa_unloading u ON u.dock_id=d.id AND u.status<>'released' LEFT JOIN ssa_dock_reservations r ON r.dock_id=d.id AND r.ended_at IS NULL WHERE d.branch_id=${branch}::uuid`,
   db.$queryRaw<any[]>`SELECT to_char(window_start AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS label,count(*)::int value FROM ssa_appointments WHERE branch_id=${branch}::uuid AND status='confirmed' GROUP BY 1 ORDER BY 1`,
    settingsForRequest,
   db.trackingRun.findFirst({where:{branchId:branch,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
   db.$queryRaw<any[]>`SELECT day::text AS day,payload->'metrics' metrics FROM ssa_daily_snapshots WHERE branch_id=${branch}::uuid ORDER BY day DESC LIMIT 30`,
   db.$queryRaw<any[]>`SELECT CASE WHEN extract(hour from finished_at AT TIME ZONE 'America/Bahia')<6 THEN 'Madrugada' WHEN extract(hour from finished_at AT TIME ZONE 'America/Bahia')<12 THEN 'Manhã' WHEN extract(hour from finished_at AT TIME ZONE 'America/Bahia')<18 THEN 'Tarde' ELSE 'Noite' END AS label,count(*)::int value,round(avg(extract(epoch from finished_at-started_at)-pause_seconds)/60)::int unload,round(avg(extract(epoch from started_at-arrived_at))/60)::int yard FROM ssa_unloading WHERE branch_id=${branch}::uuid AND finished_at IS NOT NULL GROUP BY 1 ORDER BY 1`,
   db.$queryRaw<any[]>`SELECT coalesce(sum(quantity),0)::int n FROM ssa_discrepancies WHERE branch_id=${branch}::uuid AND kind IN ('missing','damage','excess')`,
 ]);
 const metrics=[...measures(docLabels,'documentos',vals,'documentos'),{key:'volumes',label:'Total de volumes',value:vals.all_volumes,unit:'volumes',path:root+'documentos?filter=open'},...measures(volumeLabels,'volumes',vals,'armazem','v_'),...measures(tripLabels,'viagens',fleet.counts,'torre').map(m=>({...m,key:'trip_'+m.key})),
 ...['free','occupied'].map(k=>({key:k,label:k==='free'?'Docas disponíveis':'Docas ocupadas',value:docks[k],unit:'docas',path:root+'docas?filter='+k})),
 {key:'discrepancies',label:'Volumes registrados em divergências',value:discrepancy.n,unit:'volumes',path:root+'descargas'},
 {key:'appointments',label:'Agendamentos confirmados',value:appointments.reduce((s,r)=>s+r.value,0),unit:'agendamentos',path:root+'agendamentos?status=confirmed'}];
 const series=(key:string)=>history.slice().reverse().map(row=>({label:row.day,value:row.metrics.find((m:any)=>m.key===key)?.value??0,path:root+'historico?day='+row.day}));
 const buckets:Record<string,string>={overdue:'Vencidos',d0:'Hoje',d1:'Amanhã',none:'Sem prazo',other:'Após o horizonte'};
 const charts=[
 {title:'Documentos por prazo',rows:groups.filter(g=>g.g===6).map(g=>({label:buckets[g.bucket]||'D+'+g.bucket.slice(1),value:g.n,path:root+'documentos?filter=open&bucket='+g.bucket}))},
 {title:'Volumes por status',rows:groups.filter(g=>g.g===5).map(g=>({label:g.status,value:g.volumes,documents:g.n,volumes:g.volumes,path:root+'armazem?filter=open&status='+encodeURIComponent(g.status||'')}))},
 {title:'Mercadorias por filial atual',rows:groups.filter(g=>g.g===3).map(g=>({label:g.branch,value:g.n,path:root+'armazem?filter=open&branch='+encodeURIComponent(g.branch||'')}))},
 {title:'Viagens por etapa',rows:metrics.filter(m=>['trip_transfer','trip_waiting','trip_unloading','trip_check','trip_released'].includes(m.key))},
 {title:'Agendamentos por dia',rows:appointments.map(r=>({...r,path:root+'agendamentos?day='+r.label}))},
 {title:'Descargas concluídas por turno',rows:shifts},{title:'Tempo médio de descarga (min)',rows:shifts.map(r=>({label:r.label,value:r.unload}))},{title:'Tempo médio no pátio (min)',rows:shifts.map(r=>({label:r.label,value:r.yard}))},
 {title:'Evolução dos vencidos',rows:series('overdue')},{title:'Evolução dos volumes em SSA',rows:series('v_ssa')},{title:'Documentos em aberto por dia',rows:series('open')}];
 const summary=['RESUMO OPERACIONAL — SSA',day.split('-').reverse().join('/'),'','TRANSFERÊNCIAS',fleet.counts.transfer+' viagens em transferência · '+fleet.counts.etaToday+' previstas para hoje','','PÁTIO E DESCARGAS',fleet.counts.yard+' viagens no pátio · '+fleet.counts.unloading+' em descarga','','PRAZOS',vals.overdue+' vencidos · '+vals.today+' vencem hoje · '+vals.tomorrow+' vencem amanhã','','AGENDAMENTOS',metrics.at(-1)!.value+' confirmados','','PRIORIDADES',...fleet.items.slice(0,8).filter(x=>['P0','P1'].includes(x.priority)).map(x=>x.priority+' · '+x.trip+' · '+x.reasons.join(', '))].join('\n');
 const apisul=fleet.reconciliation.apisul;
 const trackingStale=apisul.stale;
 const {items,...fleetStats}=fleet;
 return {day,referenceAt:source?.referenceAt||null,updatedAt:source?.updatedAt||null,stale:!source?.referenceAt||Date.now()-+source.referenceAt>settings.staleMinutes*60000,trackingStale,metrics,charts,summary,lastSync:last?.capturedAt||null,
   fleet:{...fleetStats,items:items.slice(0,8),tableItems:[...items].sort((a,b)=>compareTripStatuses(a,b)||compareTransferDistance(a,b)),distributedCount:distributedFleet.counts.distribution||0,distributedTotals:distributedFleet.totals},
   integrations:{benner:{mode:'file',updatedAt:source?.updatedAt||null,referenceAt:source?.referenceAt||null},apisul:{...apisul,updatedAt:last?.capturedAt,count:last?.count||0,minutes:settings.apisulMinutes}},
   productivity:{shifts,scope:'Descargas com conclusão física registrada no portal'}};
}
export async function historyDay(branch:string,value:unknown){
 const day=checkedDay(value);
 const [coverage]=await db.$queryRaw<any[]>`SELECT min(reference_at) AS first FROM data_import_batches WHERE branch_id=${branch}::uuid AND status='PUBLISHED'`;
 const [snap]=await db.$queryRaw<any[]>`SELECT payload,captured_at FROM ssa_daily_snapshots WHERE branch_id=${branch}::uuid AND day=${day}::date`;
 if(snap)return {...snap.payload,day,coverageFrom:coverage.first,capturedAt:snap.captured_at};
 if(day===bahiaDay())return {...await dashboard(branch),coverageFrom:coverage.first};
 const [row]=await db.$queryRaw<any[]>`WITH versions AS (SELECT DISTINCT ON(v.document_id) v.* FROM logistics_document_versions v JOIN data_import_batches b ON b.id=v.batch_id WHERE b.status='PUBLISHED' AND b.branch_id=${branch}::uuid AND v.reference_at<((${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia') ORDER BY v.document_id,v.reference_at DESC,v.received_at DESC)
 SELECT max(reference_at) AS ref,count(*) FILTER(WHERE NOT missing AND nullif(data->>'Y','') IS NULL)::int AS open,
 count(*) FILTER(WHERE NOT missing AND nullif(data->>'Y','') IS NULL AND left(coalesce(data->>'X',data->>'W'),10)::date<${day}::date)::int overdue,
 count(*) FILTER(WHERE NOT missing AND nullif(data->>'Y','') IS NULL AND left(coalesce(data->>'X',data->>'W'),10)::date=${day}::date+1)::int tomorrow FROM versions`;
 const recorded=row.ref&&bahiaDay(row.ref)===day;
 return {day,coverageFrom:coverage.first,referenceAt:recorded?row.ref:null,metrics:recorded?measures({open:docLabels.open,overdue:docLabels.overdue,tomorrow:docLabels.tomorrow},'documentos',row,'historico').map(m=>({...m,path:root+'historico?day='+day})):[],charts:[],summary:recorded?'Observações logísticas conhecidas até o fim do dia. A cobertura pode ser parcial e não há captura confirmada das etapas locais.':'Sem cobertura nesta data.'};
}
export function dailyBennerFinalizations(branch:string,day:string){
 return db.$queryRaw<{finalizedTrips:number|null}[]>`WITH published AS NOT MATERIALIZED (
   SELECT id,reference_at FROM data_import_batches
   WHERE branch_id=${branch}::uuid AND status='PUBLISHED'
 ), bounds AS (
   SELECT ${day}::date::timestamp AT TIME ZONE 'America/Bahia' AS start_at,
          (${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia' AS end_at
 ), today_batches AS (
   SELECT p.id FROM published p,bounds WHERE p.reference_at>=start_at AND p.reference_at<end_at
 ), finalized AS NOT MATERIALIZED (
   SELECT v.batch_id,nullif(trim(v.data->>'BB'),'') AS trip FROM logistics_document_versions v
   WHERE NOT v.missing AND lower(trim(v.data->>'AD')) IN ('viagem finalizada','finalizado','finalizada')
 ), candidates AS (
   SELECT DISTINCT f.trip FROM today_batches b JOIN finalized f ON f.batch_id=b.id WHERE f.trip IS NOT NULL
 ) SELECT CASE WHEN EXISTS (SELECT 1 FROM today_batches) THEN (
   SELECT count(*)::int FROM candidates c WHERE NOT EXISTS (
     SELECT 1 FROM finalized f JOIN published p ON p.id=f.batch_id CROSS JOIN bounds
     WHERE f.trip=c.trip AND p.reference_at<bounds.start_at
   )
 ) END AS "finalizedTrips"`;
}
export async function television(branch:string){
 const settings=await readSettings(branch);
 const day=bahiaDay();
 const [d,docks,baselines,history,appointments,[production],[reconciled],[benner]]=await Promise.all([
    dashboard(branch,settings.tvIncludeDistributed,Promise.resolve(settings)),
   db.$queryRaw<any[]>`SELECT u.trip,u.status,coalesce(d.name,'Pátio') AS dock,u.expected,u.confirmed,
     (SELECT max(e.created_at) FROM ssa_events e WHERE e.branch_id=u.branch_id AND e.trip=u.trip) AS "updatedAt"
     FROM ssa_unloading u LEFT JOIN ssa_docks d ON u.dock_id=d.id WHERE u.branch_id=${branch}::uuid AND u.status<>'released' ORDER BY u.arrived_at,u.trip`,
   db.$queryRaw<any[]>`SELECT trip,initial::float8,conciliated::float8,remaining::float8,transferred::float8,unknown::float8,reference_at AS "updatedAt" FROM ssa_unload_progress_current WHERE branch_id=${branch}::uuid`,
   db.$queryRaw<any[]>`SELECT day::text AS day,payload->'metrics' AS metrics FROM ssa_daily_snapshots WHERE branch_id=${branch}::uuid ORDER BY day DESC LIMIT 14`,
   db.$queryRaw<any[]>`SELECT to_char(window_start AT TIME ZONE 'America/Bahia','YYYY-MM-DD') AS label,count(*)::int AS value
     FROM ssa_appointments WHERE branch_id=${branch}::uuid AND status='confirmed'
     AND window_start>=(${day}::date::timestamp AT TIME ZONE 'America/Bahia') GROUP BY 1 ORDER BY 1`,
   db.$queryRaw<{completed:number;volumes:number;activeHours:number|null;unloadMinutes:number|null;yardMinutes:number|null}[]>`SELECT count(*)::int AS completed,coalesce(sum(confirmed),0)::int AS volumes,
     sum(extract(epoch from finished_at-started_at)-pause_seconds) FILTER(WHERE finished_at-started_at>pause_seconds*interval '1 second')::float8/3600 AS "activeHours",
     round((avg(extract(epoch from finished_at-started_at)-pause_seconds) FILTER(WHERE finished_at-started_at>pause_seconds*interval '1 second'))/60,1)::float8 AS "unloadMinutes",
     round((avg(extract(epoch from started_at-arrived_at)) FILTER(WHERE started_at>=arrived_at))/60,1)::float8 AS "yardMinutes"
     FROM ssa_unloading WHERE branch_id=${branch}::uuid AND finished_at>=(${day}::date::timestamp AT TIME ZONE 'America/Bahia') AND finished_at<((${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia')`,
   db.$queryRaw<{reconciledTrips:number}[]>`SELECT count(*)::int AS "reconciledTrips" FROM (
     SELECT p.trip,min(p.reference_at) AS first_full
     FROM ssa_unload_progress p JOIN data_import_batches b ON b.id=p.batch_id AND b.status='PUBLISHED'
     JOIN data_import_batches base ON base.id=p.baseline_id AND base.status='PUBLISHED'
     WHERE p.branch_id=${branch}::uuid AND p.initial>0 AND p.conciliated=p.initial AND p.discrepancies=0
     GROUP BY p.trip
   ) completions WHERE (first_full AT TIME ZONE 'America/Bahia')::date=${day}::date`,
   dailyBennerFinalizations(branch,day),
 ]);
 return presentTelevision(d,settings,{docks,baselines,history,appointments,production:{...production,...reconciled,...benner}});
}

