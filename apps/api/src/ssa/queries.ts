import { Prisma } from '@prisma/client';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import { db } from '../db';
import { Actor } from '../access';
import { parse, uuid, ensure } from '../validation';
import { bahiaDay, conditions, documentColumns, facts, horizonOf, latestBennerPublication, paging } from './deadlines';
import { columns, headers } from './import-reader';
import { readSettings } from './settings';
import { matchTracking } from './tracking-service';
import { apisulAvailability } from './apisul-availability';
import { apisulDistanceScope, apisulEtaScope, isVerifiedLogisticsRun } from '../apisul-source';
import { integrationOptions } from './integrations';
import { deadlineHistory, documentTiming } from './deadline-history';
import { documentOccurrenceSource } from './occurrence-source';
import { documentChanges } from './history';
import { addMeasures, compareTransferDistance, compareTripStatuses, deadlineWindow, finalTransferDistance, hasStartedPortalUnload, matrixValues, towerStatuses, tripStatus, tripTotals, resolveLocation } from './tower-domain';
const sql=Prisma.sql;

export async function documents(branch:string,q:any,publicationId?:string|null){
 let scope={...q},tripIds:string[]|null=null,route:Prisma.Sql|null=null;
 if(q.tripQuery){
  ensure(typeof q.tripQuery==='string'&&q.tripQuery.length<=4000,'Consulta da torre inválida.');
  const selected=Object.fromEntries(new URLSearchParams(q.tripQuery));
  const fleet=await trips(branch,selected,true);tripIds=fleet.items.map(x=>x.trip);
  publicationId=fleet.bennerPublication?.id??null;
  const unit=await db.branch.findUniqueOrThrow({where:{id:branch},select:{code:true,name:true}});
  route=tripEligibility(unit,selected).scope;
  scope={...selected,...q,importScope:selected.importScope,q:undefined,priority:undefined,filter:q.filter||'open'};
 }
 const {page,pageSize}=paging(q), prefix=facts(branch,bahiaDay(),horizonOf(q.horizon),q.deadlineMode), base=conditions(scope,publicationId);
 if(q.documentFilter!==undefined)ensure(q.documentFilter==='occurrence','Filtro de detalhe inválido.');
 const additional:Prisma.Sql[]=[];
 if(tripIds!==null)additional.push(sql`trip=ANY(${tripIds}::text[])`);
 if(route)additional.push(route);
 if(q.documentFilter==='occurrence')additional.push(sql`nullif(trim(occurrence),'') IS NOT NULL`);
 const withDetails=(base:Prisma.Sql,clauses=additional)=>clauses.length?sql`${base} ${base.strings.join('').trim()?sql`AND`:sql`WHERE`} ${Prisma.join(clauses,' AND ')}`:base;
 const where=withDetails(base);
 const includeStatuses=q.includeStatuses==='1';
 const statusList=sql`coalesce(array_agg(DISTINCT status ORDER BY status) FILTER (WHERE nullif(trim(status),'') IS NOT NULL),ARRAY[]::text[])`;
 const orders:Record<string,Prisma.Sql>={priority:sql`priority,selected_due NULLS LAST`,deadline:sql`selected_due NULLS LAST,priority`,volumes:sql`volumes DESC`,weight:sql`weight DESC`,number:sql`number`};
 const sort=String(q.documentSort||'priority');
 ensure(Object.hasOwn(orders,sort),'Ordenação de documentos inválida.');
 const includeTreatment=q.measureFilter==='critical'||q.treatmentContext==='true';
 const treatmentContext=includeTreatment?sql`,(SELECT jsonb_build_object(
   'id',t.id,'assigneeId',t.assignee_id,'assignee',u.name,'nextAction',t.next_action,'dueAt',t.due_at)
   FROM ssa_treatments t LEFT JOIN users u ON u.id=t.assignee_id
   WHERE t.document_id=facts.id AND t.branch_id=facts.branch_id
   ORDER BY t.created_at DESC,t.id DESC LIMIT 1) AS "latestTreatment"`:Prisma.empty;
 const prioritySummary=includeTreatment?sql`,jsonb_build_object(
   'p0',count(*) FILTER (WHERE priority='P0')::int,
   'p1',count(*) FILTER (WHERE priority='P1')::int,
   'untreated',count(*) FILTER (WHERE treatment IS NULL)::int) AS "prioritySummary"`:Prisma.empty;
 const partyColumns:Record<string,string>={payer:'I',sender:'L',client:'N',receiver:'P'};
 const party=String(q.partyOptions||'');
 if(party)ensure(Object.hasOwn(partyColumns,party),'Participante inválido.');
 const [items,[totals],statusRows,partyOptions]=await Promise.all([
  db.$queryRaw<any[]>(sql`${prefix} SELECT ${documentColumns}${treatmentContext} FROM facts ${where} ORDER BY ${orders[sort]},number,id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
  db.$queryRaw<{total:number;volumes:number;weight:number|null;statuses?:string[];prioritySummary?:{p0:number;p1:number;untreated:number}}[]>(sql`${prefix} SELECT count(*)::int AS total,coalesce(sum(volumes),0)::float8 AS volumes,sum((data->>'AG')::numeric)::float8 AS weight ${includeStatuses&&!scope.status?sql`,${statusList} AS statuses`:Prisma.empty}${prioritySummary} FROM facts ${where}`),
  includeStatuses&&scope.status?db.$queryRaw<{statuses:string[]}[]>(sql`${prefix} SELECT ${statusList} AS statuses FROM facts ${withDetails(conditions({...scope,status:undefined},publicationId))}`):[],
  party?db.$queryRaw<{name:string;documents:number;overdue:number}[]>(sql`${prefix}
   SELECT data->>${partyColumns[party]} AS name,count(*)::int AS documents,
          count(*) FILTER(WHERE bucket='overdue')::int AS overdue
   FROM facts ${withDetails(base,[...additional,sql`nullif(trim(data->>${partyColumns[party]}),'') IS NOT NULL`])} GROUP BY 1
   ORDER BY documents DESC,name LIMIT 8`):[],
 ]);
 const {statuses,...measures}=totals;
 return {items,...(party?{partyOptions}:{}),total:totals.total,totals:measures,page,pageSize,...(includeStatuses?{statuses:statusRows[0]?.statuses??statuses??[]}: {})};
}
export async function detail(actor:Actor, rawId:string) {
 const id=parse(uuid,rawId), branch=actor.branchId;
 const [row]=await db.$queryRaw<any[]>(sql`${facts(branch,bahiaDay(),7)} SELECT ${documentColumns},data FROM facts WHERE id=${id}::uuid`);
 if(!row)throw new NotFoundException('Documento não encontrado nesta filial.');
 const versions=await db.$queryRaw<any[]>`SELECT v.reference_at AS "referenceAt",v.received_at AS "receivedAt",v.data->>'AD' AS status,coalesce(nullif(v.data->>'X',''),v.data->>'W') AS due,v.data->>'W' AS "originalDue",v.data->>'X' AS "currentDue",v.missing
 FROM logistics_document_versions v JOIN data_import_batches b ON b.id=v.batch_id WHERE v.document_id=${id}::uuid AND b.status='PUBLISHED' ORDER BY v.reference_at DESC,v.received_at DESC`;
 const events=await db.$queryRaw<any[]>`SELECT e.seq::text AS id,e.kind,e.created_at AS "receivedAt",e.trip FROM ssa_events e WHERE e.branch_id=${branch}::uuid AND (e.detail->>'documentId'=${id} OR e.detail->'documents' ? ${id} OR (e.detail->'owner'->>'kind'='document' AND e.detail->'owner'->>'id'=${id}) OR EXISTS(SELECT 1 FROM ssa_manifest m JOIN ssa_unloading u USING(branch_id,trip) WHERE m.document_id=${id}::uuid AND m.trip=e.trip AND m.branch_id=e.branch_id AND e.created_at>=u.arrived_at)) ORDER BY e.created_at DESC`;
 const appointments=await db.$queryRaw<any[]>`SELECT a.id,status,protocol,window_start AS "windowStart",window_end AS "windowEnd" FROM ssa_appointments a JOIN ssa_appointment_documents m ON m.appointment_id=a.id WHERE m.document_id=${id}::uuid AND a.branch_id=${branch}::uuid ORDER BY a.window_start NULLS LAST,a.id`;
 const treatments=await db.$queryRaw<any[]>`SELECT t.status,t.note,t.next_action AS "nextAction",u.name AS assignee,t.created_at AS "createdAt" FROM ssa_treatments t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.document_id=${id}::uuid AND t.branch_id=${branch}::uuid ORDER BY t.created_at DESC`;
 const sensitive=new Set('I J L M N O P Q Z AA AB AF AY BD AN AP BI BJ BK BL BM'.split(' '));
 const privileged=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
 const labels:Record<string,string>={J:'CGC/CPF do tomador',M:'CGC/CPF do remetente',O:'CGC/CPF do destinatário',Q:'CGC/CPF do recebedor',AY:'Motorista do número de viagem',BD:'Motorista da viagem atual'};
 const {data,...document}=row;
 const tracking=await db.$queryRaw<any[]>`SELECT e.captured_at AS "capturedAt",e.observed_at AS "observedAt",e.data->>'location' AS location,e.data->'extra'->>'eta' AS eta,e.data->'extra'->>'etaScope' AS "etaScope",e.data->'extra'->>'latitude' AS latitude,e.data->'extra'->>'longitude' AS longitude FROM ssa_tracking_events e WHERE e.branch_id=${branch}::uuid AND (e.tracking_trip=trim(${String(data.BB||'')}) OR EXISTS(SELECT 1 FROM ssa_tracking_matches m WHERE m.branch_id=e.branch_id AND m.tracking_trip=e.tracking_trip AND m.trip=trim(${String(data.BB||'')}) AND m.captured_at=e.captured_at)) ORDER BY e.captured_at DESC,e.id DESC LIMIT 30`;
 const [additional]=privileged?await db.$queryRaw<{extra:Record<string,{label:string;value:unknown}>}[]>`SELECT extra FROM logistics_documents WHERE id=${id}::uuid AND branch_id=${branch}::uuid`:[];
 const [changes,sourceOccurrences]=await Promise.all([documentChanges(actor,id),documentOccurrenceSource(branch,id)]);
 return {changes,sourceOccurrences,timing:documentTiming(data,bahiaDay()),document:{...document,sourceDivergence:!!document.localStatus&&String(document.localStatus).toLocaleLowerCase('pt-BR')!==String(document.status).toLocaleLowerCase('pt-BR')},versions,events,appointments,treatments,tracking,additionalFields:Object.entries(additional?.extra||{}).map(([column,v])=>({column,...v})),deadlineHistory:deadlineHistory(versions),fields:columns.map((column,i)=>({column,label:labels[column]||headers[i],value:!privileged&&sensitive.has(column)&&data[column]!=null?'Restrito':data[column]}))};
}

function tripEligibility(branchUnit:{code:string;name:string},q:any){
 const unitCode=branchUnit.code.toUpperCase(),unitName=branchUnit.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z]/g,'').toUpperCase();
 const routeToUnit=sql`regexp_replace(upper(coalesce(data->>'BF','')), '[^A-Z0-9]', '', 'g') ~ ${unitCode+'$'}
   AND regexp_replace(upper(coalesce(data->>'U','')), '[^A-Z]', '', 'g') ~ ${'('+unitCode+'|'+unitName+'|'+unitName+unitCode+')$'}
   AND nullif(trip,'') IS NOT NULL`;
 const selectedOrigin=String(q.distributedOrigin||'all').trim();
 ensure(selectedOrigin.length<=120,'Origem das cargas distribu\u00eddas inv\u00e1lida.');
 const distributedOriginScope=selectedOrigin.toLowerCase()==='all'?sql`true`:/^[A-Za-z]{3}$/.test(selectedOrigin)
   ?sql`upper(coalesce(data->>'AE','')) ~ ${'(^|[^A-Z0-9])'+selectedOrigin.toUpperCase()+'([^A-Z0-9]|$)'}`
   :sql`upper(trim(coalesce(data->>'AE','')))=${selectedOrigin.toLocaleUpperCase('pt-BR')}`;
 const originIsOutsideUnit=sql`regexp_replace(upper(coalesce(data->>'AE','')), '[^A-Z0-9]', '', 'g') NOT IN (${unitCode},${unitName},${unitName+unitCode})`;
 return {routeToUnit,originIsOutsideUnit,scope:sql`${routeToUnit}
   AND (stage IS NOT NULL OR lower(status) IN ('aguardando descarregamento','em descarregamento','em transferência',
     'aguardando agendamento','aguardando conferência','em conferência','carreta liberada','liberado','liberada',
     'finalizar viagem','finalizado','viagem finalizada','truck ou baú vazio','vazio')
   OR (${q.includeDistributed==='true'} AND status='Distribu\u00eddo' AND ${originIsOutsideUnit} AND ${distributedOriginScope}))`};
}
export async function trips(branch:string,q:any,all=false,requestSettings?:ReturnType<typeof readSettings>){
 const {page,pageSize}=paging(q),day=bahiaDay(),[settings,branchUnit]=await Promise.all([requestSettings??readSettings(branch),db.branch.findUnique({where:{id:branch},select:{code:true,name:true}})]),window=deadlineWindow({...q,horizon:q.horizon||settings.deadlineHorizon},day),horizon=window.horizon;
 ensure(branchUnit,'Unidade operacional não encontrada.');
 const measureUnit=String(q.mode||'docs');ensure(['docs','volumes','cte','rps','scheduled','critical'].includes(measureUnit),'Critério de contagem inválido.');
 const etaFrom=q.etaFrom?checkedEta(q.etaFrom):null,etaTo=q.etaTo?checkedEta(q.etaTo):null;
 const prefix=facts(branch,day,horizon,q.deadlineMode);
 const latest=q.importScope==='latest';
 const [publication]=latest?await db.$queryRaw<{id:string;reference_at:Date;published_at:Date|null}[]>(
  latestBennerPublication(sql`${branch}::uuid`)
 ):[];
 const publicationId=publication?.id??null;
 const documentScope=conditions({...q,filter:'open',q:undefined,trip:undefined,priority:undefined},publicationId);
 const unitCode=branchUnit.code.toUpperCase();
 const unitDisplayName=unitCode==='SSA'?'Salvador':unitCode==='FEC'?'Feira de Santana':branchUnit.name.replace(/\s*-\s*\b[A-Z]{3}\s*$/i,'').trim()||unitCode;
 const {routeToUnit,originIsOutsideUnit,scope:routeScope}=tripEligibility(branchUnit,q);
 const rows=await db.$queryRaw<any[]>(sql`${prefix},
  eligible_documents AS (SELECT * FROM facts ${documentScope} AND ${routeScope}),
  grouped AS (SELECT trip,bucket,left(selected_due,10) AS deadline_date,count(*)::int AS docs,sum(volumes)::int AS volumes,sum(weight)::float8 AS weight,
    count(*) FILTER(WHERE type='CT-e')::int AS cte,count(*) FILTER(WHERE type='RPS')::int AS rps,
    count(*) FILTER(WHERE nullif(trim(occurrence),'') IS NOT NULL)::int AS "occurrenceDocs",
    count(*) FILTER(WHERE scheduled IS NOT NULL)::int appointments,count(*) FILTER(WHERE priority IN ('P0','P1'))::int AS "criticalDocs",
    min(data->>'BD') AS driver,min(data->>'BC') AS tractor,min(data->>'BG') AS trailer1,min(data->>'BH') AS trailer2,min(data->>'AE') AS current_branch,
    min(data->>'BF') AS line,min(status) AS status,
    array_remove(array_agg(DISTINCT status),NULL) AS source_statuses,array_remove(array_agg(DISTINCT "customerRuleReason"),NULL) AS client_reasons,bool_or(status='Em Transfer\u00eancia') AS transfer,
    bool_or(status='Aguardando Descarregamento') AS waiting,bool_or(status='Em Descarregamento') AS unloading,
    bool_or(occurrence ~* 'avaria|retida|falta com busca') AS critical,min(scheduled) AS scheduled,min(selected_due) AS due,min(priority) AS priority,
    count(distinct (data->>'BD',data->>'BC',data->>'BG',data->>'BH',data->>'BF'))>1 AS inconsistent
    FROM eligible_documents WHERE nullif(trip,'') IS NOT NULL
    GROUP BY trip,bucket,left(selected_due,10))
  SELECT g.*,y.status AS stage,y.arrived_at AS "arrivedAt", y.confirmed,y.expected, dock.name AS dock,
   p.priority AS override,p.note AS reason
  FROM grouped g LEFT JOIN ssa_unloading y ON y.branch_id=${branch}::uuid AND y.trip=g.trip
  LEFT JOIN ssa_docks dock ON dock.id=y.dock_id
  LEFT JOIN LATERAL (SELECT priority,note FROM ssa_priority_overrides WHERE branch_id=${branch}::uuid AND trip=g.trip ORDER BY created_at DESC,id DESC LIMIT 1)p ON true ORDER BY g.trip,g.bucket`);
 // Only aggregate buckets arrive here. No document payload is sent to the browser.
 const groups=new Map<string,any>();
 for(const r of rows){
   let g=groups.get(r.trip);
   if(!g){g={...r,vehicleInconsistent:Boolean(r.inconsistent),docs:0,cte:0,rps:0,volumes:0,weight:0,appointments:0,criticalDocs:0,occurrenceDocs:0,buckets:{},byDate:{},sourceStatuses:[],reasons:[],score:0};groups.set(r.trip,g);}
   g.sourceStatuses=[...new Set([...g.sourceStatuses,...r.source_statuses])];
   for(const key of ['driver','tractor','trailer1','trailer2','line'])if(g[key]!==r[key]){g.inconsistent=true;g.vehicleInconsistent=true;}
   if(g.current_branch!==r.current_branch)g.inconsistent=true;
   for(const key of ['docs','cte','rps','volumes','weight','appointments','criticalDocs','occurrenceDocs'])g[key]+=r[key];
   for(const reason of r.client_reasons||[]){const text='Regra de cliente: '+reason;if(!g.reasons.includes(text))g.reasons.push(text);}
   for(const key of ['critical','inconsistent','transfer','waiting','unloading'])g[key]||=r[key];
   g.vehicleInconsistent||=Boolean(r.inconsistent);
   if(r.scheduled&&(!g.scheduled||r.scheduled<g.scheduled))g.scheduled=r.scheduled;
   if(r.due&&(!g.due||r.due<g.due))g.due=r.due;
   if(r.priority<g.priority)g.priority=r.priority;
   const bucket=g.buckets[r.bucket]||={docs:0,volumes:0,cte:0,rps:0,appointments:0,criticalDocs:0,scheduled:0,critical:0};
   addMeasures(bucket,r);bucket.scheduled+=r.appointments;bucket.critical+=r.criticalDocs;
   if(r.deadline_date)addMeasures(g.byDate[r.deadline_date]||={},r);
 }
 // A released/empty operation remains traceable even after its documents leave
 // the open-document population. Its manifest is not counted as new cargo.
 const physical=await db.$queryRaw<any[]>`SELECT y.trip,y.status AS stage,y.arrived_at AS "arrivedAt",y.started_at AS "startedAt",y.finished_at AS "finishedAt",y.driver,y.tractor,y.trailers,y.confirmed,y.expected,d.name AS dock,
   p.priority AS override,p.note AS reason
   FROM ssa_unloading y LEFT JOIN ssa_docks d ON d.id=y.dock_id
   LEFT JOIN LATERAL(SELECT priority,note FROM ssa_priority_overrides WHERE branch_id=${branch}::uuid AND trip=y.trip ORDER BY created_at DESC,id DESC LIMIT 1)p ON true
   WHERE y.branch_id=${branch}::uuid`;
 for(const row of physical)if(!groups.has(row.trip)&&q.importScope!=='latest'&&!q.reportDeadline&&!['type','client','clientCnpj','epp','branch','from','to','origin','destination','documentNumber','occurrenceText','appointment','withVolumes','dueDates','dueBefore','dueAfter','dueDate','dueFrom','dueTo'].some(k=>q[k])){const [trailer1,trailer2]=String(row.trailers||'').split(' / ');groups.set(row.trip,{...row,trailer1,trailer2,docs:0,cte:0,rps:0,volumes:0,weight:0,appointments:0,criticalDocs:0,occurrenceDocs:0,buckets:{},byDate:{},sourceStatuses:[],reasons:[],score:0,priority:'P4',physicalOnly:true});}
 const [tracking,trackingLast,trackingAttempt,apisulOptions]=await Promise.all([db.$queryRaw<any[]>`SELECT p.*,r.source AS "trackingSource",r.message AS "captureMessage",e.extra,m.trip AS manual FROM apisul_current_tracking p
   JOIN apisul_tracking_history r ON r.id=p."runId"
   LEFT JOIN ssa_tracking_current_detail e ON e.branch_id=p."branchId" AND e.trip=p.trip AND e.run_id=r.id
   LEFT JOIN ssa_tracking_matches m ON m.branch_id=p."branchId" AND m.tracking_trip=p.trip AND m.captured_at=r."capturedAt"
   WHERE p."branchId"=${branch}::uuid`,
   db.trackingRun.findFirst({where:{branchId:branch,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
   db.trackingRun.findFirst({where:{branchId:branch,source:'APISUL',status:{not:'RUNNING'}},orderBy:{createdAt:'desc'}}),
   integrationOptions(branch)]);
 const apisul=apisulAvailability(apisulOptions,trackingLast,trackingAttempt,settings.apisulMinutes);
 const apisulSnapshotFresh=!apisul.stale;
 const trackingHistory=await db.$queryRaw<any[]>`SELECT DISTINCT ON (coalesce(m.trip,e.tracking_trip))
   coalesce(m.trip,e.tracking_trip) AS trip,e.data->>'location' AS location,e.observed_at AS "observedAt",e.data->'extra' AS extra,e.data->'distanceKm' AS km,e.data->>'destination' AS destination,r.source,r.message
   FROM ssa_tracking_events e JOIN apisul_tracking_history r ON r.id=e.run_id LEFT JOIN ssa_tracking_matches m
   ON m.branch_id=e.branch_id AND m.tracking_trip=e.tracking_trip AND m.captured_at=e.captured_at
   WHERE e.branch_id=${branch}::uuid
   ORDER BY coalesce(m.trip,e.tracking_trip),e.captured_at DESC,e.id DESC`;
 const lastKnownByTrip=new Map<string,any>(trackingHistory.map(row=>[row.trip,row]));
 const candidates=[...groups.values()].filter(x=>tripStatus(x).key==='transfer').map(x=>({trip:x.trip,tractors:[x.tractor].filter(Boolean),trailers:[x.trailer1,x.trailer2].filter(Boolean),drivers:[x.driver].filter(Boolean),lines:[x.line].filter(Boolean)}));
 const trackers=new Map<string,any>(),trackingConflicts=new Set<string>();
 for(const t of tracking){
   const verified=isVerifiedLogisticsRun(t.trackingSource,t.captureMessage);
   t.extra={...t.extra,etaScope:apisulEtaScope(t.extra?.eta,t.destination,t.extra?.etaScope,verified),distanceScope:apisulDistanceScope(t.distanceKm,t.destination,t.extra?.distanceScope,verified)};
   const match=matchTracking(t as any,candidates,t.manual);
   for(const candidate of match.match==='conflict'?match.candidates:[])trackingConflicts.add(candidate);
   if(match.linkedTrip){if(trackers.has(match.linkedTrip)){trackers.set(match.linkedTrip,null);trackingConflicts.add(match.linkedTrip);}else trackers.set(match.linkedTrip,t);}
 }
  const plateKey=(value:unknown)=>String(value||'').replace(/[^a-z0-9]/gi,'').toUpperCase();
  const unloadingCandidates=[...groups.values()].filter(x=>tripStatus(x).key==='unloading'&&!x.vehicleInconsistent)
    .map(x=>({trip:x.trip,tractors:[x.tractor].filter(Boolean),trailers:[x.trailer1,x.trailer2].filter(Boolean),drivers:[x.driver].filter(Boolean),lines:[x.line].filter(Boolean)}));
  const activeUnloadingTrailers=new Map<string,string>();
  const ambiguousUnloadingTrips=new Set<string>();
  if(apisulSnapshotFresh)for(const t of tracking){
    if(t.trackingSource!=='APISUL'||!t.observedAt||Date.now()-+t.observedAt>settings.apisulMinutes*3*60000
      ||+t.observedAt>Date.now()+60000||t.extra?.gpsStatus&&t.extra.gpsStatus!=='ok')continue;
    const match=matchTracking(t as any,unloadingCandidates);
    if(match.match==='conflict'){
      for(const trip of match.candidates){ambiguousUnloadingTrips.add(trip);activeUnloadingTrailers.delete(trip);}
      continue;
    }
    if(!match.linkedTrip)continue;
    const group=groups.get(match.linkedTrip);
    if(!group||group.vehicleInconsistent)continue;
    if(ambiguousUnloadingTrips.has(group.trip))continue;
    const reportedTrailers=[t.trailer,t.extra?.trailer2].filter((plate):plate is string=>typeof plate==='string'&&plate.trim()!=='');
    const trailers=reportedTrailers.filter((plate,index)=>reportedTrailers.findIndex(other=>plateKey(other)===plateKey(plate))===index);
    if(trailers.length!==1){activeUnloadingTrailers.delete(group.trip);ambiguousUnloadingTrips.add(group.trip);continue;}
    const plate=group.trailer1&&plateKey(group.trailer1)===plateKey(trailers[0])?group.trailer1
      :group.trailer2&&plateKey(group.trailer2)===plateKey(trailers[0])?group.trailer2:null;
    if(!plate){activeUnloadingTrailers.delete(group.trip);ambiguousUnloadingTrips.add(group.trip);continue;}
    const previous=activeUnloadingTrailers.get(group.trip);
    if(previous&&plateKey(previous)!==plateKey(plate)){activeUnloadingTrailers.delete(group.trip);ambiguousUnloadingTrips.add(group.trip);continue;}
    activeUnloadingTrailers.set(group.trip,plate);
  }
 const stageNames:Record<string,string>={arrived:'Aguardando descarregamento',assigned:'Doca atribu\u00edda',positioned:'Em posicionamento',unloading:'Em descarregamento',paused:'Descarga pausada',finished:'Aguardando confer\u00eancia',checking:'Em confer\u00eancia',released:'Carreta liberada'};
 const reconciliationLabels:Record<string,string>={monitored:'Monitorada no Apisul',unconfirmed:'A confirmar no Apisul',stale:'Sincroniza\u00e7\u00e3o Apisul desatualizada',unavailable:'Sem sincroniza\u00e7\u00e3o v\u00e1lida',conflict:'Diverg\u00eancia de rastreamento',manual:'Posi\u00e7\u00e3o manual'};
 for(const g of groups.values()){
   const state=tripStatus(g);g.statusKey=state.key;g.statusColor=state.color;g.statusIcon=state.icon;
   g.activeTrailer=state.key==='unloading'?activeUnloadingTrailers.get(g.trip)||null:null;
   if(g.stage)g.status=stageNames[g.stage]||g.status;else g.status=state.label;
   const t=state.key==='transfer'?trackers.get(g.trip):null;
   const compatible=!!t&&(!g.vehicleInconsistent||t.manual===g.trip);
   const trackingConflict=trackingConflicts.has(g.trip)||!!t&&!!g.vehicleInconsistent&&!compatible;
   g.reconciliation=state.key!=='transfer'?null:trackingConflict?'conflict':t?.trackingSource==='MANUAL'?'manual':!trackingLast?(trackingAttempt?.status==='FAILED'?'stale':'unavailable'):!apisulSnapshotFresh?'stale':compatible&&t?.trackingSource==='APISUL'?'monitored':'unconfirmed';
   g.reconciliationLabel=g.reconciliation?reconciliationLabels[g.reconciliation]:undefined;
   const lastKnown=lastKnownByTrip.get(g.trip);
   if(state.key==='transfer'&&!compatible&&!trackingConflict&&!g.vehicleInconsistent&&lastKnown?.source==='APISUL'){
     const verified=isVerifiedLogisticsRun(lastKnown.source,lastKnown.message);
     const {km,destination,extra}=lastKnown;
     g.lastReportedArrival={
       distanceKm:apisulDistanceScope(km,destination||'',extra?.distanceScope,verified)==='destination'?km:null,
       eta:apisulEtaScope(extra?.eta,destination||'',extra?.etaScope,verified)==='destination'?extra?.eta:null,
     };
   }
   const observedAt=compatible?t.observedAt:lastKnown?.observedAt||null;
   const gpsStale=state.key==='transfer'&&(!compatible||t?.trackingSource!=='MANUAL'&&!apisulSnapshotFresh||!observedAt||Date.now()-+observedAt>settings.apisulMinutes*3*60000||!!t?.extra?.gpsStatus&&t.extra.gpsStatus!=='ok');
   const resolvedLocation=resolveLocation({eligible:true,unitCode,unitName:unitDisplayName,statusKey:state.key,stage:g.stage,currentBranch:g.current_branch,tracking:compatible?t:null,gpsStale,trackingConflict,lastKnownLocation:compatible?t.location:lastKnown?.location||null});
   const useTrackingVehicle=state.key==='transfer'&&compatible;
   Object.assign(g,resolvedLocation,{locationSource:resolvedLocation.source,observedAt,origin:compatible?t.origin:null,
     nextStop:compatible?t.extra?.nextStop:lastKnown?.extra?.nextStop||null,gpsStale,
     driver:useTrackingVehicle&&t.driver?t.driver:g.driver,tractor:useTrackingVehicle&&t.tractor?t.tractor:g.tractor,
     trailer1:useTrackingVehicle&&t.trailer?t.trailer:g.trailer1,trailer2:useTrackingVehicle&&t.extra?.trailer2?t.extra.trailer2:g.trailer2,
     latitude:compatible?t.extra?.latitude:null,longitude:compatible?t.extra?.longitude:null});
   g.etaScope=compatible?t.extra?.etaScope:null;
   const route=String(g.line||'').split(/\s+(?:[-–—]|->)\s+|\s*[→>]\s*/).filter(Boolean);
   g.origin=g.origin||(route.length>1?route[0]:null);
   // The Benner route scope already validates the destination for these trips.
   g.destination=g.physicalOnly?null:unitCode;
   g.etaDay=g.etaScope==='destination'&&g.eta?bahiaDay(new Date(g.eta)):null;
   g.risk=null;g.riskReason='Necessária previsão de chegada a SSA e prazo ou janela.';
   if(g.gpsStale&&g.eta&&g.etaScope==='destination')g.riskReason='Risco indeterminado: a previsão depende de posição sem atualização confiável.';
   if(!g.gpsStale&&g.eta&&g.etaScope==='destination'&&!g.stage&&(g.scheduled||g.due)){
     const minutes=settings.yardMinutes+settings.unloadMinutes+settings.checkMinutes+settings.prepareMinutes+settings.driveMinutes;
     const estimated=new Date(+new Date(g.eta)+minutes*60000);
     const limit=Math.min(g.scheduled?+g.scheduled:Infinity,g.due?+new Date((g.due.length===10?g.due+'T23:59:59':g.due)+'-03:00'):Infinity);
     g.risk=+estimated>limit;g.estimatedReady=estimated;g.riskReason='Estimativa após chegada: pátio '+settings.yardMinutes+' min, descarga '+settings.unloadMinutes+', conferência '+settings.checkMinutes+', preparação '+settings.prepareMinutes+' e trajeto final '+settings.driveMinutes+' min.';
     if(g.risk){g.priority='P0';g.score+=settings.risk;g.reasons.push('Risco de perder o prazo ou agendamento. Avaliar reserva de doca e equipe.');}
   }
   g.progress=g.expected?100*g.confirmed/g.expected:null;
   g.emptyConfirmed=['finished','checking','released'].includes(g.stage)&&g.expected>0&&g.confirmed>=g.expected||state.key==='sourceEmpty';
   g.matrix=matrixValues(g,window,measureUnit);g.totalGeneral=g.matrix.totalGeneral;
   g.waitMinutes=g.arrivedAt&&!['released','unloading','checking','finished','paused'].includes(g.stage)?Math.max(0,Math.floor((Date.now()-+g.arrivedAt)/60000)):null;
   for(const [bucket,key,label] of [['overdue','overdue','vencidos'],['d0','today','vencem hoje'],['d1','tomorrow','vencem amanhã'],['d2','day2','vencem em dois dias']] as const){
     const n=g.buckets[bucket]?.docs;if(n){g.score+=settings[key];g.reasons.push(n+' documento(s) '+label);}
   }
   if(g.critical){g.score+=settings.occurrence;g.reasons.push('Ocorrência crítica');}
   if(g.scheduled&&+g.scheduled-Date.now()<86400000){g.score+=settings.appointment;g.reasons.push('Janela de agendamento próxima');}
   if(g.waitMinutes>settings.waitMinutes){g.score+=settings.wait;g.priority=g.priority<'P2'?g.priority:'P2';g.reasons.push('Espera no pátio acima do limite');}
   if(g.override){g.priority=g.override;g.reasons.unshift(g.reason);}
   if(!settings.priorityEnabled){g.priority=g.override||'P3';g.score=0;g.reasons=['Prioridade automática desativada',...(g.override?[g.reason]:[])];}
   if(g.reasons.length===0)g.reasons.push('Sem critério adicional de urgência');
   delete g.bucket;
 }
 const arrives=(x:any,offset:number)=>!x.stage&&x.etaScope==='destination'&&x.eta&&bahiaDay(new Date(x.eta))===new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10);
 const match:Record<string,(x:any)=>boolean>={critical:x=>['P0','P1'].includes(x.priority),near:x=>x.statusKey==='transfer'&&!x.stage&&!x.gpsStale&&x.distanceScope==='destination'&&x.distanceKm!=null&&x.distanceKm<=80,risk:x=>x.risk,etaToday:x=>arrives(x,0),etaTomorrow:x=>arrives(x,1),transfer:x=>!x.stage&&x.transfer,waiting:x=>['arrived','assigned','positioned'].includes(x.stage)||(!x.stage&&x.waiting),unloading:x=>['unloading','paused'].includes(x.stage)||(!x.stage&&x.unloading),yard:x=>!!x.stage&&x.stage!=='released',released:x=>x.stage==='released'||x.statusKey==='released',finished:x=>x.stage==='finished'||x.statusKey==='finished',checking:x=>x.stage==='checking'||x.statusKey==='checking',check:x=>['checking','finished'].includes(x.stage),empty:x=>x.emptyConfirmed,inconsistent:x=>x.inconsistent};
 Object.assign(match,{trackingMonitored:(x:any)=>x.reconciliation==='monitored',trackingUnconfirmed:(x:any)=>x.reconciliation==='unconfirmed',trackingStale:(x:any)=>x.reconciliation==='stale',trackingUnavailable:(x:any)=>x.reconciliation==='unavailable',trackingConflict:(x:any)=>x.reconciliation==='conflict',manualTracking:(x:any)=>x.reconciliation==='manual'});
 const trackingFilters=['trackingMonitored','trackingUnconfirmed','trackingStale','trackingUnavailable','trackingConflict','manualTracking'];
 ensure(!q.trackingFilter||trackingFilters.includes(q.trackingFilter),'Situação de rastreamento inválida.');
 const statusOptions=[...towerStatuses];
 for(const key of ['transfer','waiting','unloading'])match[key]=x=>x.statusKey===key;
 for(const g of groups.values()){const definition=tripStatus(g);if(!statusOptions.some(s=>s.key===definition.key))statusOptions.push(definition);}
 for(const state of statusOptions)if(state.kind==='status'&&!match[state.key])match[state.key]=x=>x.statusKey===state.key;
 if(q.filter&&!Object.hasOwn(match,q.filter))throw new BadRequestException('Filtro de viagens inválido.');
 const needle=String(q.q||'').toLocaleLowerCase('pt-BR');
 const fields=['driver','tractor','trailer1','trailer2','line'] as const;
 const contains=(value:unknown,term:unknown)=>String(value||'').toLocaleLowerCase('pt-BR').includes(String(term).toLocaleLowerCase('pt-BR'));
 const eligible=[...groups.values()].filter(x=>(!q.trip||x.trip===q.trip)&&fields.every(k=>!q[k]||contains(x[k],q[k]))&&
   (q.bitrem!=='true'||(x.trailer1&&x.trailer2&&normalizePlate(x.trailer1)!==normalizePlate(x.trailer2)))&&
   (!q.trailer||[x.trailer1,x.trailer2].some(v=>contains(v,q.trailer)))&&(!q.vehicle||[x.tractor,x.trailer1,x.trailer2].some(v=>contains(v,q.vehicle)))&&
   [x.trip,x.driver,x.tractor,x.trailer1,x.trailer2,x.line].join(' ').toLocaleLowerCase('pt-BR').includes(needle));
 const sorts=['trip','driver','tractor','trailer1','trailer2','line','origin','destination','status','docs','cte','rps','volumes','weight','priority','distanceKm','eta','observedAt','totalGeneral','waitMinutes'];
 const requested=String(q.sort||q.sortBy||'priority'),orderKey=requested.replace(/^-/,'');
 const key=sorts.includes(orderKey)?orderKey:'priority',direction=requested.startsWith('-')||q.sortOrder==='desc'?-1:1;
 const groupField=({status:'statusKey',priority:'priority',branch:'current_branch',line:'line',eta:'etaDay'} as Record<string,string>)[q.groupBy];
 const statuses=String(q.statuses||'').split(',').filter(Boolean);ensure(statuses.length<=50&&statuses.every(k=>Object.hasOwn(match,k)),'Seleção de status inválida.');
 const distanceBound=(value:unknown)=>{
   if(value==null||value==='')return null;
   const parsed=Number(value);
   ensure(Number.isFinite(parsed)&&parsed>=0,'Quilometragem inválida.');
   return parsed;
 };
 const kmMin=distanceBound(q.kmMin),kmMax=distanceBound(q.kmMax);
 const withinDistance=(x:any)=>(kmMin===null&&kmMax===null)||(x.distanceScope==='destination'&&x.distanceKm!=null&&
   (kmMin===null||x.distanceKm>=kmMin)&&(kmMax===null||x.distanceKm<=kmMax));
 const filtered=eligible.filter(x=>(!q.filter||match[q.filter](x))&&
   (!q.trackingFilter||match[q.trackingFilter](x))&&
   (!q.location||contains(x.location,q.location))&&withinDistance(x)&&
   (!q.tripOrigin||contains(x.origin,q.tripOrigin))&&(!q.tripDestination||contains(x.destination,q.tripDestination))&&
   (q.hasOverdue!=='true'||x.buckets.overdue?.docs>0)&&(q.emptyOnly!=='true'||match.empty(x))&&
   (q.finalizeOnly!=='true'||match.pendingFinalize(x))&&(!q.priority||x.priority===q.priority)&&
   (!etaFrom||x.etaScope==='destination'&&x.eta&&bahiaDay(new Date(x.eta))>=etaFrom)&&
   (!etaTo||x.etaScope==='destination'&&x.eta&&bahiaDay(new Date(x.eta))<=etaTo));
 const list=filtered.filter(x=>(!statuses.length||statuses.some(k=>match[k](x)))&&
   (q.critical!=='true'||match.critical(x))).sort((a,b)=>{
   if(q.groupBy==='status'){
     const statusOrder=compareTripStatuses(a,b);
     if(statusOrder)return statusOrder;
   }
   if(groupField&&a[groupField]!==b[groupField]){
     if(!a[groupField])return 1;
     if(!b[groupField])return -1;
     const groupOrder=String(a[groupField]).localeCompare(String(b[groupField]),'pt-BR',{numeric:true});
     if(groupOrder)return groupOrder;
   }
   if(q.groupBy==='status'||q.filter==='transfer'||statuses.length===1&&statuses[0]==='transfer'){
     const distanceOrder=compareTransferDistance(a,b);
     if(distanceOrder)return distanceOrder;
   }
   const x=key==='distanceKm'?finalTransferDistance(a):a[key];
   const y=key==='distanceKm'?finalTransferDistance(b):b[key];
   if(x==null&&y!=null)return 1;if(x!=null&&y==null)return -1;
   const result=x==null&&y==null?0:typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'pt-BR',{numeric:true});
   return result*direction||b.score-a.score||a.trip.localeCompare(b.trip);
 });
 const counts:Record<string,number>={all:list.length,...Object.fromEntries(Object.entries(match).map(([k,fn])=>[k,list.filter(fn).length]))};
 const facetCounts={all:filtered.length,...Object.fromEntries(statusOptions.filter(s=>s.key!=='all').map(({key})=>[key,filtered.filter(match[key]).length]))};
 const transferRows=list.filter(x=>x.statusKey==='transfer');
 const reconciliation={transfer:transferRows.length,monitored:transferRows.filter(x=>x.reconciliation==='monitored').length,
   unconfirmed:transferRows.filter(x=>x.reconciliation==='unconfirmed').length,stale:transferRows.filter(x=>x.reconciliation==='stale').length,
   conflict:transferRows.filter(x=>x.reconciliation==='conflict').length,manual:transferRows.filter(x=>x.reconciliation==='manual').length,unavailable:transferRows.filter(x=>x.reconciliation==='unavailable').length,
   snapshotAt:trackingLast?.capturedAt||null,snapshotStale:!apisulSnapshotFresh,apisul};
 const items=all?list:list.slice((page-1)*pageSize,page*pageSize),totals=tripTotals(list,window,measureUnit),pageTotals=tripTotals(items,window,measureUnit);
 const groupsBy=(key:'statusKey'|'line')=>{
   const summary=new Map<string,{count:number;docs:number;volumes:number}>();
   for(const row of list){
     const id=String(row[key]||'');
     const totals=summary.get(id)||{count:0,docs:0,volumes:0};
     totals.count++;totals.docs+=row.docs;totals.volumes+=row.volumes;
     summary.set(id,totals);
   }
   return summary;
 };
 const byStatus=groupsBy('statusKey');
 const statusSummary=statusOptions.filter(s=>s.kind==='status').map(s=>({...s,count:0,docs:0,volumes:0,...byStatus.get(s.key)}));
 const lineSummary=q.groupBy==='line'?Object.fromEntries(groupsBy('line')):undefined;
 const groupSummary:Record<string,any>=Object.create(null);
 if(groupField&&!all){
  const visibleGroups=new Map(items.map(x=>[String(x[groupField]||''),[] as any[]]));
   for (const row of list) {
     const id=String(row[groupField]||'');
     visibleGroups.get(id)?.push(row);
   }
   for(const [id,rows] of visibleGroups)groupSummary[id]=tripTotals(rows,window,measureUnit);
 }
 const [benner]=all||latest?[]:await db.$queryRaw<{updatedAt:Date}[]>`SELECT published_at AS "updatedAt" FROM data_import_batches WHERE branch_id=${branch}::uuid AND status='PUBLISHED' AND mode<>'historical' ORDER BY published_at DESC NULLS LAST LIMIT 1`;
 const visibleTrips=all?[]:items.map(row=>row.trip);
 if(visibleTrips.length){
   const progress=await db.$queryRaw<any[]>`SELECT refs.trip,to_jsonb(p) AS "bennerProgress",
      (SELECT count(*)::int FROM ssa_discrepancies x WHERE x.branch_id=${branch}::uuid AND x.trip=refs.trip) AS discrepancies,
      (SELECT max(e.created_at) FROM ssa_events e WHERE e.branch_id=${branch}::uuid AND e.trip=refs.trip
        AND e.kind IN ('arrive','assign','position','start','pause','resume','volume','discrepancy','finish','check','release')) AS "localUpdatedAt"
      FROM unnest(${visibleTrips}::text[]) refs(trip)
      LEFT JOIN ssa_unload_progress_current p ON p.branch_id=${branch}::uuid AND p.trip=refs.trip`;
   for(const row of progress)Object.assign(groups.get(row.trip),row);
 }
 const distributedOrigins=q.includeDistributed==='true'?await db.$queryRaw<{value:string;docs:number;trips:number}[]>(sql`${prefix}
   SELECT trim(data->>'AE') AS value,count(DISTINCT id)::int AS docs,count(DISTINCT trip)::int AS trips
   FROM facts ${conditions({filter:'open',importScope:q.importScope},publicationId)} AND ${routeToUnit} AND status='Distribu\u00eddo' AND ${originIsOutsideUnit}
     AND nullif(trim(data->>'AE'),'') IS NOT NULL
   GROUP BY trim(data->>'AE') ORDER BY trim(data->>'AE')`):[];
 const unloadingSources=latest?{
  bennerTrips:list.filter(row=>row.unloading).map(row=>String(row.trip)),
  portalTrips:physical.filter(row=>hasStartedPortalUnload(row.stage,row.startedAt,row.finishedAt))
   .map(row=>({trip:String(row.trip),startedAt:row.startedAt as Date,paused:row.stage==='paused'})),
 }:undefined;
 const bennerPublication=publication?{id:publication.id,referenceAt:publication.reference_at,publishedAt:publication.published_at}:null;
 return {day,horizon,window,unit:measureUnit,items,total:list.length,baseTotal:eligible.length,page,pageSize,counts,facetCounts,totals,pageTotals,statusOptions,statusSummary,lineSummary,groupSummary,distributedOrigins,reconciliation,branchUnit,bennerPublication,unloadingSources,
  bennerUpdatedAt:latest?bennerPublication?.publishedAt??null:benner?.updatedAt??null,
  scope:'Documentos em aberto elegíveis aos filtros e operações físicas registradas. Vínculos de veículos e placas únicas são contagens distintas.'};
}
const normalizePlate=(value:string)=>value.replace(/[\s-]/g,'').toUpperCase();
function checkedEta(value:unknown){const text=String(value);ensure(/^\d{4}-\d\d-\d\d$/.test(text)&&!isNaN(Date.parse(text))&&new Date(text).toISOString().slice(0,10)===text,'Data de chegada inválida.');return text;}
export async function tripDetail(actor:Actor,reference:string,q:any={}) {
  ensure(reference.length>0&&reference.length<=160,'Número da viagem inválido.');
  const b=actor.branchId;
  const latest=q.importScope==='latest';
  const documentQuery={q:q.q,documentSort:q.documentSort,page:q.page,pageSize:q.pageSize,
    deadlineMode:q.deadlineMode,documentFilter:q.documentFilter,trip:reference};
  const [fleet,docs,sessions,events,tracking,appointments,treatments]=await Promise.all([
    trips(b,{trip:reference,pageSize:1,deadlineMode:q.deadlineMode,horizon:q.horizon||7,includeDistributed:'true',importScope:q.importScope}),
    latest?null:documents(b,{...documentQuery,includeDelivered:'true'}),
    db.$queryRaw<any[]>`SELECT * FROM ssa_unloading WHERE branch_id=${b}::uuid AND trip=${reference}`,
    db.$queryRaw<any[]>`SELECT e.seq::text AS id,e.kind,e.created_at AS "createdAt",e.created_at AS "receivedAt",e.detail,u.name AS "userName",'Portal Operacional' AS source FROM ssa_events e JOIN users u ON u.id=e.user_id WHERE e.branch_id=${b}::uuid AND e.trip=${reference} ORDER BY e.seq DESC LIMIT 100`,
    db.$queryRaw<any[]>`SELECT e.captured_at AS "capturedAt",e.observed_at AS "observedAt",e.data FROM ssa_tracking_events e WHERE e.branch_id=${b}::uuid AND e.tracking_trip=${reference} ORDER BY e.id DESC LIMIT 50`,
    db.$queryRaw<any[]>`SELECT a.*,array_agg(concat_ws(' ',d.data->>'G',d.data->>'E',nullif(d.data->>'F','')) ORDER BY d.data->>'E',d.id) AS documents FROM ssa_appointments a JOIN ssa_appointment_documents m ON m.appointment_id=a.id JOIN logistics_documents d ON d.id=m.document_id WHERE a.branch_id=${b}::uuid AND d.branch_id=a.branch_id AND d.active AND trim(d.data->>'BB')=${reference} GROUP BY a.id ORDER BY a.window_start NULLS LAST,a.id`,
    db.$queryRaw<any[]>`SELECT t.status,t.note,t.next_action AS "nextAction",t.created_at AS "createdAt",d.data->>'E' AS document,u.name AS assignee FROM ssa_treatments t JOIN logistics_documents d ON d.id=t.document_id LEFT JOIN users u ON u.id=t.assignee_id WHERE t.branch_id=${b}::uuid AND trim(d.data->>'BB')=${reference} ORDER BY t.created_at DESC LIMIT 100`,
  ]);
  let trip=fleet.items[0]||sessions[0];
  if(!trip&&!latest){
    const [historical]=await db.$queryRaw<any[]>`SELECT count(*)::int docs,coalesce(sum((data->>'AI')::integer),0)::int volumes,
      count(*) FILTER(WHERE data->>'G'='CT-e')::int cte,count(*) FILTER(WHERE data->>'G'='RPS')::int rps,
      min(data->>'BD') driver,min(data->>'BC') tractor,min(data->>'BG') AS "trailer1",min(data->>'BH') AS "trailer2",min(data->>'BF') line
      FROM logistics_documents WHERE branch_id=${b}::uuid AND active AND trim(data->>'BB')=${reference}`;
    if(historical.docs>0)trip={...historical,trip:reference,status:'Documentos fora da população em aberto',historicalOnly:true,reasons:['Resumo dos documentos preservados na base; sem inferência de chegada ou liberação física.']};
  }
  if(!trip)throw new NotFoundException('Viagem não encontrada na base ou na operação local.');
  const sources={documents:'Benner — última base publicada',physical:'Eventos confirmados no Portal Operacional',tracking:'Capturas Apisul ou registros manuais autorizados'};
  if(actor.role==='VIEWER'){for(const e of events){delete e.detail;delete e.userName;}for(const t of treatments){delete t.note;delete t.nextAction;delete t.assignee;}for(const a of appointments){delete a.note;delete a.details;}}
  const unloadingHistory=await db.$queryRaw<any[]>`SELECT to_jsonb(p) payload FROM ssa_unload_progress p JOIN data_import_batches b ON b.id=p.batch_id AND b.status='PUBLISHED' JOIN data_import_batches initial ON initial.id=p.baseline_id AND initial.status='PUBLISHED' WHERE p.branch_id=${b}::uuid AND p.trip=${reference} ORDER BY p.reference_at DESC,b.published_at DESC LIMIT 100`;
  const scopedDocs=docs??await documents(b,{...documentQuery,filter:'open',importScope:'latest'},fleet.bennerPublication?.id??null);
  return {trip,unloadingHistory:unloadingHistory.map(row=>row.payload),documents:scopedDocs,session:sessions[0]||null,events,tracking,appointments,treatments,sources};
}

