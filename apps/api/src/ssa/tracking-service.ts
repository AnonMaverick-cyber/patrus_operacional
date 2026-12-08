import { z } from 'zod';
import { Actor } from '../access';
import { db,transaction } from '../db';
import { ensure,parse } from '../validation';
import { publishPositions,syncTracking } from '../tracking';
import { apisulAvailability } from './apisul-availability';
import { integrationOptions } from './integrations';
import { apisulDistanceScope, apisulEtaScope, isVerifiedLogisticsRun } from '../apisul-source';
import { recordEvent,requireTrip,tripField,noteField } from './yard';
import { readSettings } from './settings';

type Trip={trip:string,tractors:string[],trailers:string[],drivers:string[],lines:string[]};
const norm=(s:string)=>s.replace(/\s/g,'').toUpperCase();
const plateNorm=(s:string)=>s.replace(/[^a-z0-9]/gi,'').toUpperCase();
export function matchTracking(p:{trip:string,tractor:string,trailer:string},trips:Trip[],manual?:string){
  if(manual && trips.some(t=>t.trip===manual))return {match:'manual',linkedTrip:manual,candidates:[manual]};
  const hasNumber=Boolean(p.trip) && !p.trip.startsWith('@TRACK/');
  const candidates=hasNumber?trips.filter(t=>norm(t.trip)===norm(p.trip)):trips.filter(t=>t.tractors.some(v=>plateNorm(v)===plateNorm(p.tractor)) && (!p.trailer||t.trailers.some(v=>plateNorm(v)===plateNorm(p.trailer))));
  const choices=candidates.map(t=>t.trip);
  if(!choices.length)return {match:'unmatched',linkedTrip:null,candidates:[]};
  const t=candidates[0];
  if(choices.length!==1||t.tractors.length>1||t.drivers.length>1||t.lines.length>1
    ||(p.tractor&&t.tractors.length&&!t.tractors.some(v=>plateNorm(v)===plateNorm(p.tractor)))||(p.trailer&&t.trailers.length&&!t.trailers.some(v=>plateNorm(v)===plateNorm(p.trailer))))
    return {match:'conflict',linkedTrip:null,candidates:choices};
  return {match:hasNumber?'confirmed':'probable',linkedTrip:hasNumber?t.trip:null,candidates:choices};
}
export const trackingExtras=z.object({
  trailer2:z.string().trim().max(12).optional(), nextStop:z.string().trim().max(240).optional(),
  eta:z.iso.datetime({offset:true}).optional(),etaScope:z.enum(['destination','next_stop','unknown']).default('unknown'),
  distanceScope:z.enum(['destination','next_stop','unknown']).default('unknown'),
  latitude:z.number().finite().min(-90).max(90).optional(),longitude:z.number().finite().min(-180).max(180).optional(),
}).refine(x=>(x.latitude===undefined)===(x.longitude===undefined),'Informe ambas as coordenadas.');
export async function positions(a:Actor,input:unknown){
  const p=parse(z.object({rows:z.array(z.record(z.string(),z.unknown())).min(1).max(10000),capturedAt:z.iso.datetime({offset:true}).optional()}),input);
  const at=p.capturedAt?new Date(p.capturedAt):new Date();
  ensure(+at<=Date.now()+60000,'A captura está no futuro.');
  const rows=p.rows.map(row=>{
    ensure(/^(SSA|SALVADOR(?:\s*[-–—]\s*SSA)?)$/i.test(String(row.destination||'').trim()),'A captura manual deve conter apenas destinos SSA.');
    const external=row.trip || (row.trackingId?'@TRACK/'+String(row.trackingId):'');
    ensure(!row.trip||!String(row.trip).startsWith('@TRACK/'),'Identificador de viagem inválido.');
    const extra=parse(trackingExtras,row);
    return {...row,...extra,trip:external};
  });
  return transaction(async tx=>{
    const run=await publishPositions(tx,a.branchId,'MANUAL','',at,rows);
    await recordEvent(tx,a,'tracking_import',{id:run.id,count:run.count});return run;
  });
}
export async function tracking(a:Pick<Actor,'branchId'>,q:any={}){
  const b=a.branchId, search=String(q.q||'').trim().toLowerCase().slice(0,140), page=parse(z.coerce.number().int().min(1).max(100000),q.page||1);
  const [trips, runs,manual,rows]=await Promise.all([
    db.$queryRaw<Trip[]>`SELECT trim(data->>'BB') AS trip,
      coalesce(array_remove(array_agg(DISTINCT nullif(data->>'BC','')),NULL),'{}') tractors,
      array_remove(array_agg(DISTINCT nullif(data->>'BG',''))||array_agg(DISTINCT nullif(data->>'BH','')),NULL) trailers,
      array_remove(array_agg(DISTINCT nullif(data->>'BF','')),NULL) lines,array_remove(array_agg(DISTINCT nullif(data->>'BD','')),NULL) drivers
      FROM logistics_documents WHERE branch_id=${b}::uuid AND active AND NOT missing AND NOT historical_only AND nullif(data->>'Y','') IS NULL AND nullif(trim(data->>'BB'),'') IS NOT NULL GROUP BY trim(data->>'BB')`,
    db.trackingRun.findMany({where:{branchId:b},orderBy:{createdAt:'desc'},take:20}),
    db.$queryRaw<any[]>`SELECT * FROM ssa_tracking_matches WHERE branch_id=${b}::uuid`,
    db.$queryRaw<any[]>`SELECT p.*,r."capturedAt",r.source AS "trackingSource",r.message AS "captureMessage",e.extra,previous.data->'extra'->>'eta' prev_eta
      FROM apisul_current_tracking p JOIN apisul_tracking_history r ON p."runId"=r.id
      LEFT JOIN ssa_tracking_current_detail e ON e.branch_id=p."branchId" AND e.trip=p.trip AND e.run_id=p."runId"
      LEFT JOIN LATERAL(SELECT data FROM ssa_tracking_events WHERE branch_id=p."branchId" AND tracking_trip=p.trip ORDER BY captured_at DESC,id DESC OFFSET 1 LIMIT 1)previous ON true
      WHERE p."branchId"=${b}::uuid AND (position(${search} IN lower(concat_ws(' ',p.trip,p.tractor,p.location,p.driver,p.trailer)))>0) ORDER BY CASE WHEN p."distanceKm" >= 0 AND (e.extra->>'distanceScope'='destination' OR (coalesce(e.extra->>'distanceScope','')<>'next_stop' AND r.source='APISUL' AND r.message ~ '^[0-9]+ viagens na Bahia em [0-9]+ página[(]s[)][.] [0-9]+ com destino SSA([.]|$)' AND trim(p.destination) ~* '^(SSA|SALVADOR([[:space:]]*[-–—][[:space:]]*SSA)?)$')) THEN p."distanceKm" END ASC NULLS LAST, p.trip LIMIT 101 OFFSET ${(page-1)*100}`
  ]);
  const staleMinutes=(await readSettings(b)).apisulMinutes*3;
  const [apisulLast,apisulAttempt,manualLast,options]=await Promise.all([
    db.trackingRun.findFirst({where:{branchId:b,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
    db.trackingRun.findFirst({where:{branchId:b,source:'APISUL',status:{not:'RUNNING'}},orderBy:{createdAt:'desc'}}),
    db.trackingRun.findFirst({where:{branchId:b,source:'MANUAL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
    integrationOptions(b),
  ]);
  const apisul=apisulAvailability(options,apisulLast,apisulAttempt,staleMinutes/3);
  const latest=apisul.stale && manualLast?.capturedAt
    && (!apisulLast?.capturedAt || manualLast.capturedAt > apisulLast.capturedAt) ? manualLast : apisulLast;
  return {rows:rows.slice(0,100).map(p=>{
    const m=manual.find(x=>x.tracking_trip===p.trip && +x.captured_at===+p.capturedAt);
    const gpsStale=p.trackingSource==='APISUL'&&apisul.stale || !p.observedAt || Date.now()-+p.observedAt>staleMinutes*60000 || !!p.extra?.gpsStatus&&p.extra.gpsStatus!=='ok';
    const result=matchTracking(p,trips,m?.trip);
    const {captureMessage,...position}=p;
    const verified=isVerifiedLogisticsRun(p.trackingSource,captureMessage);
    const extra={...p.extra,etaScope:apisulEtaScope(p.extra?.eta,p.destination,p.extra?.etaScope,verified),distanceScope:apisulDistanceScope(p.distanceKm,p.destination,p.extra?.distanceScope,verified)};
    return {...position,...extra,...result,gpsStale,alerts:[gpsStale?'GPS sem atualização':null,
      result.match==='conflict'?'Divergência com a base':null,
      !gpsStale&&extra.distanceScope==='destination'&&p.distanceKm!=null&&p.distanceKm<=80?'Próxima de Salvador':null,
      extra.etaScope==='destination'&&extra.eta&&+new Date(extra.eta)<Date.now()?'Previsão de chegada ultrapassada':null,
      extra.eta&&p.prev_eta&&extra.eta!==p.prev_eta?'Previsão alterada':null].filter(Boolean)};
  }),hasMore:rows.length>100,runs,last:latest,apisulLast:apisulLast?.capturedAt||null,apisul,
    stale:!latest?.capturedAt||Date.now()-+latest.capturedAt>staleMinutes*60000||(latest.source==='APISUL'&&apisul.stale),
    configured:apisul.enabled,minutes:staleMinutes/3};
}
export async function manualMatch(a:Actor,input:unknown){
  const p=parse(z.object({trackingTrip:tripField,trip:tripField,note:noteField.min(3)}),input);
  return transaction(async tx=>{
    await requireTrip(tx,a.branchId,p.trip);const source=await tx.trackingPosition.findFirst({where:{branchId:a.branchId,trip:p.trackingTrip},orderBy:{run:{capturedAt:'desc'}},include:{run:true}});
    ensure(source?.run.capturedAt,'Posição não encontrada.');
    await tx.$executeRaw`INSERT INTO ssa_tracking_matches(branch_id,tracking_trip,trip,note,user_id,captured_at)
      VALUES(${a.branchId}::uuid,${p.trackingTrip},${p.trip},${p.note},${a.id}::uuid,${source.run.capturedAt})
      ON CONFLICT(branch_id,tracking_trip) DO UPDATE SET trip=excluded.trip,note=excluded.note,user_id=excluded.user_id,captured_at=excluded.captured_at`;
    await recordEvent(tx,a,'tracking_match',p,p.trip);return p;
  });
}
export async function towerSync(a:Actor){ensure(process.env.APISUL_ENABLED!=='false','Sincronização Apisul desabilitada.');return syncTracking(a,true);}

