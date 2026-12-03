import { Controller, Get, Post, Req, Query } from '@nestjs/common';
import { z } from 'zod';
import path from 'node:path';
import { db, transaction, Tx } from './db';
import { Actor, authorize, can } from './access';
import { ensure, parse, validatePlate } from './validation';
import { audit } from './ledger';
import { readSettings } from './ssa/settings';
import { apisulConfigured, apisulSources, collectionTimeout, isApisulSsa, readLiveSnapshot } from './apisul-source';
import { integrationCredentials, integrationOptions } from './ssa/integrations';

export const trackingFields=['trip','destination','origin','tractor','trailer','driver','location','progress','distanceKm','departedAt','observedAt','status'];
export const trackingRequired=['trip','destination','tractor'];
const short=z.string().trim().max(500).default('');
const optionalNumber=(max:number)=>z.preprocess(x=>x===''||x==null?null:Number(String(x).replace(',','.')),z.number().finite().min(0).max(max).nullable());
const optionalDate=z.preprocess(x=>x||null,z.coerce.date().nullable());
const normalizedTrip=(v:string)=>v.replace(/\s+/g,'').toUpperCase();
const ssa=isApisulSsa;
export function position(input:any) {
  const row=parse(z.object({trip:short.pipe(z.string().min(1)),destination:short.pipe(z.string().min(1)),origin:short,tractor:short.pipe(z.string().min(1)),trailer:short,driver:short,location:z.string().trim().max(1600).default(''),progress:optionalNumber(100),distanceKm:optionalNumber(50000),departedAt:optionalDate,observedAt:optionalDate,status:short}),input);
  return {...row,trip:normalizedTrip(row.trip),tractor:validatePlate(row.tractor),trailer:row.trailer?validatePlate(row.trailer):''};
}
export function readActiveSnapshot(filename:string) {
  // The upstream collector publishes its active batch and rows in a single SQLite transaction.
  const { DatabaseSync }=require('node:sqlite');
  const source=new DatabaseSync(path.resolve(filename),{readOnly:true});
  try {
    source.exec('BEGIN');
    const batch=source.prepare("SELECT b.id,b.created,b.summary FROM apisul_batches b JOIN config c ON c.value=b.id AND c.key='active_apisul_ssa' JOIN datasets d ON d.id='posicoes_ssa' AND d.source='apisul' AND d.active_batch=b.id WHERE b.state='confirmed'").get();
    ensure(batch,'A fonte ainda não publicou uma captura confirmada.');
    const summary=JSON.parse(batch.summary);
    ensure(summary.origin==='apisul' && !summary.blocked,'A captura está bloqueada na origem.');
    const columns=source.prepare('PRAGMA table_info(apisul_positions)').all().map((c:any)=>c.name);
    const eta=columns.includes('eta')?'eta':'NULL';
    const point=columns.includes('point')?'point':'NULL';
    const etaScope=columns.includes('eta_scope')?"CASE WHEN eta_scope IN ('destination','next_stop') THEN eta_scope ELSE 'unknown' END":"'unknown'";
    const distanceScope=columns.includes('distance_scope')?"CASE WHEN distance_scope IN ('destination','next_stop') THEN distance_scope ELSE 'unknown' END":"'unknown'";
    const rows=source.prepare(`SELECT trip,destination_group AS destination,origin,horse AS tractor,trailer,driver,location,progress,distance_km AS distanceKm,started_at AS departedAt,${eta} AS eta,${point} AS nextStop,${etaScope} AS etaScope,${distanceScope} AS distanceScope FROM apisul_positions WHERE batch=?`).all(batch.id);
    ensure(rows.length===summary.valid && rows.every((r:any)=>ssa(r.destination)),'A contagem ou o destino da captura diverge da publicação.');
    return {rows,version:String(batch.id),capturedAt:new Date(batch.created)};
  } finally {source.close();}
}
export async function publishPositions(tx:Tx,branchId:string,source:string,version:string,capturedAt:Date,inputs:any[],claim?:{id:string;message:string}) {
  ensure(!isNaN(+capturedAt)&&inputs.length<=10000,'Captura inválida.');
  const rows=inputs.map(input=>({row:position(input),input})).filter(({row})=>ssa(row.destination));
  ensure(new Set(rows.map(({row})=>row.trip)).size===rows.length,'Viagem duplicada na captura.');
  if(source==='APISUL')ensure(rows.length===inputs.length,'A captura automática inclui destinos fora de SSA.');
  const previous=await tx.trackingRun.findFirst({where:{branchId,source,status:'SUCCESS'},orderBy:{capturedAt:'desc'}});
  ensure(!previous?.capturedAt||previous.capturedAt<=capturedAt,'Já existe uma captura mais recente.');
  const publication={branchId,source,sourceVersion:version,capturedAt,status:'SUCCESS',count:rows.length};
  const run=claim?await tx.trackingRun.update({where:{id:claim.id,status:'RUNNING'},data:{...publication,message:claim.message}}):await tx.trackingRun.create({data:publication});
  if(source==='APISUL'){
    await tx.trackingPosition.deleteMany({where:{branchId,run:{source:'APISUL'},trip:{notIn:rows.map(({row})=>row.trip)}}});
    await tx.$executeRaw`DELETE FROM ssa_tracking_current_detail d WHERE d.branch_id=${branchId}::uuid AND NOT EXISTS(
      SELECT FROM apisul_current_tracking p WHERE p."branchId"=d.branch_id AND p.trip=d.trip)`;
  }
  for(const {row,input} of rows){
    const where={branchId_trip:{branchId,trip:row.trip}};
    const old=await tx.trackingPosition.findUnique({where});
    const keep=old && old.tractor===row.tractor;
    const olderGps=!!(old?.observedAt && row.observedAt && row.observedAt<old.observedAt);
    const data={...row,location:olderGps&&keep?old.location:row.location || (keep?old.location:''),
      observedAt:row.observedAt??(keep && (!row.location||row.location===old.location)?old.observedAt:null),branchId,runId:run.id};
    const extra=Object.fromEntries(['eta','etaScope','distanceScope','nextStop','trailer2','latitude','longitude','gpsPlate','gpsSource','gpsStatus','gpsCheckedAt'].filter(k=>input[k]!=null).map(k=>[k,input[k]]));
    const hasGps=input.latitude!=null||input.longitude!=null;
    if(hasGps)ensure(typeof input.latitude==='number'&&Number.isFinite(input.latitude)&&Math.abs(input.latitude)<=90&&typeof input.longitude==='number'&&Number.isFinite(input.longitude)&&Math.abs(input.longitude)<=180,'Coordenadas GPS inválidas.');
    if(input.gpsPlate)ensure([row.tractor,row.trailer,input.trailer2].includes(validatePlate(input.gpsPlate)),'A placa da posição GPS não pertence à viagem.');
    if(keep&&(!hasGps||olderGps)){
      const [previous]=await tx.$queryRaw<{extra:any}[]>`SELECT extra FROM ssa_tracking_current_detail WHERE branch_id=${branchId}::uuid AND trip=${row.trip} AND run_id=${old.runId}::uuid`;
      const gps=previous?.extra;
      const sameVehicle=gps?.gpsPlate?[row.tractor,row.trailer,input.trailer2].includes(gps.gpsPlate):old.trailer===row.trailer;
      if(sameVehicle&&gps?.latitude!=null&&gps?.longitude!=null&&(!row.departedAt||!!old.observedAt&&old.observedAt>=row.departedAt)){
        for(const key of ['latitude','longitude','gpsPlate','gpsSource'])if(gps[key]!=null)extra[key]=gps[key];
        data.observedAt=old.observedAt;data.location=old.location;extra.gpsStatus=input.gpsStatus||'preserved';
      }else if(olderGps){delete extra.latitude;delete extra.longitude;data.observedAt=old.observedAt;}
    }
    await tx.trackingPosition.upsert({where,create:data,update:data});
    await tx.$executeRaw`INSERT INTO ssa_tracking_current_detail(branch_id,trip,run_id,extra)
     VALUES(${branchId}::uuid,${row.trip},${run.id}::uuid,${JSON.stringify(extra)}::jsonb)
     ON CONFLICT(branch_id,trip) DO UPDATE SET run_id=EXCLUDED.run_id,extra=EXCLUDED.extra`;
    const event=JSON.stringify({...data,extra});
    await tx.$executeRaw`INSERT INTO ssa_tracking_events(branch_id,tracking_trip,run_id,observed_at,captured_at,data)
      SELECT ${branchId}::uuid,${row.trip},${run.id}::uuid,${data.observedAt},${capturedAt},${event}::jsonb
      WHERE (${event}::jsonb-'runId'#-'{extra,gpsCheckedAt}') IS DISTINCT FROM (
        SELECT data-'runId'#-'{extra,gpsCheckedAt}' FROM ssa_tracking_events
        WHERE branch_id=${branchId}::uuid AND tracking_trip=${row.trip}
        ORDER BY captured_at DESC,id DESC LIMIT 1)`;
  }
  return run;
}
export async function syncTracking(manual?:Actor,tower=false) {
  if(manual)authorize(manual,tower?'operational':'apisul','import');
  if(process.env.APISUL_ENABLED==='false'){if(manual)ensure(false,'Sincronização desabilitada.');return;}
  const { collector: availableCollector, snapshot: availableSnapshot } = apisulSources();
  if(!availableCollector && !availableSnapshot && !manual)return;
  const branch=await db.branch.findUnique({where:{code:'SSA'}});
  ensure(branch && (!manual||branch.id===manual.branchId),'Monitoramento disponível para a filial SSA.');
  const options=await integrationOptions(branch.id);
  if(options.enabled===false||options.mode==='manual'){if(manual)ensure(false,'Integração desativada pelo administrador.');return;}
  const filename=options.mode==='browser'?undefined:availableSnapshot;
  const collector=options.mode==='corporate'?undefined:availableCollector;
  if(!collector && !filename && !manual)return;
  ensure(collector||filename,'Configure a fonte Apisul no servidor.');
  const captureOrigin=collector?'BROWSER':'SQLITE';
  const minutes=(await readSettings(branch.id)).apisulMinutes;
  const decision=await transaction(async tx=>{
    const [lock]=await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(41705331) AS locked`;
    if(!lock.locked)return {status:'BUSY'} as const;
    const last=await tx.trackingRun.findFirst({where:{branchId:branch.id,source:'APISUL'},orderBy:{createdAt:'desc'}});
    if(last?.status==='RUNNING'){
      if(Date.now()-+last.createdAt<collectionTimeout+60000)return {status:'BUSY'} as const;
      await tx.trackingRun.update({where:{id:last.id},data:{status:'FAILED',message:'Coleta interrompida.'}});
    }
    const recent=last?.status==='FAILED'?await tx.trackingRun.findMany({where:{branchId:branch.id,source:'APISUL'},orderBy:{createdAt:'desc'},take:4,select:{status:true}}):[];
    const failures=recent.findIndex(r=>r.status!=='FAILED');
    const delay=minutes*60000*2**(failures<0?recent.length:failures);
    if(!manual&&last&&Date.now()-+last.createdAt<delay)return;
    const run=await tx.trackingRun.create({data:{branchId:branch.id,source:'APISUL',sourceVersion:'',captureOrigin,status:'RUNNING',message:'Coleta em andamento.'}});
    return {status:'CLAIMED',id:run.id} as const;
  });
  if(decision?.status!=='CLAIMED')return decision;
  let errorMessage='Não foi possível validar a captura confirmada do coletor.';
  try {
    const capture=collector?await readLiveSnapshot(collector,await integrationCredentials(branch.id),options.url):readActiveSnapshot(filename!);
    return await transaction(async tx=>{
      const current=await tx.trackingRun.findFirst({where:{branchId:branch.id,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}});
      if(!collector && current?.sourceVersion===capture.version && current.capturedAt?.getTime()===capture.capturedAt.getTime()){
        await tx.trackingRun.delete({where:{id:decision.id,status:'RUNNING'}});return current;
      }
      if(current?.capturedAt && capture.capturedAt<current.capturedAt)
        return tx.trackingRun.update({where:{id:decision.id,status:'RUNNING'},data:{sourceVersion:capture.version,capturedAt:capture.capturedAt,status:'STALE',message:'A captura da origem é anterior à posição publicada.'}});
      const run=await publishPositions(tx,branch.id,'APISUL',capture.version,capture.capturedAt,capture.rows,{id:decision.id,message:'message' in capture?String(capture.message):''});
      if(manual)await audit(tx,manual,'SYNC','apisul',run.id,{count:run.count});
      return run;
    });
  } catch(error) {
    if(error instanceof Error && ['Configuração do coletor incompleta.','Login Apisul sem confirmação.','A listagem mudou entre as duas leituras.','A listagem SSA está incompleta.','Não foi possível concluir a leitura do site Apisul.'].includes(error.message))errorMessage=error.message;
    return db.trackingRun.update({where:{id:decision.id,status:'RUNNING'},data:{status:'FAILED',message:errorMessage}});
  }
}
export async function trackingView(actor:Actor,q:any={}) {
  authorize(actor,'apisul');
  const branchId=actor.branchId;
  const [rows,runs,apisulLast,apisulAttempt,manualLast,branch,settings,details]=await Promise.all([
    db.trackingPosition.findMany({where:{branchId},orderBy:{trip:'asc'}}),
    db.trackingRun.findMany({where:{branchId},orderBy:{createdAt:'desc'},take:20}),
    db.trackingRun.findFirst({where:{branchId,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
    db.trackingRun.findFirst({where:{branchId,source:'APISUL'},orderBy:{createdAt:'desc'}}),
    db.trackingRun.findFirst({where:{branchId,source:'MANUAL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}}),
    db.branch.findUniqueOrThrow({where:{id:branchId}}),
    readSettings(branchId),
    db.$queryRaw<{trip:string,runId:string,extra:any}[]>`SELECT trip,run_id AS "runId",extra FROM ssa_tracking_current_detail WHERE branch_id=${branchId}::uuid`,
  ]);
  const last=apisulConfigured()?apisulLast:manualLast;
  const extras=new Map(details.map(r=>[r.runId+'/'+r.trip,r.extra || {}]));
  const tractors=[...new Set(rows.map(r=>r.tractor))];
  const transfers=can(actor,'transfers') && rows.length?await db.transfer.findMany({where:{destinationId:branchId,tractor:{in:tractors},status:{notIn:['CANCELLED','REVERSED']}},select:{id:true,code:true,trip:true,tractor:true,trailer:true}}):[];
  const dispatches=can(actor,'dispatches') && rows.length?await db.dispatch.findMany({where:{branchId,vehicle:{plate:{in:tractors}},status:{notIn:['CANCELLED','REVERSED']}},select:{id:true,code:true,trip:true,trailer:true,vehicle:{select:{plate:true}}}}):[];
  const docs=[...transfers.map(t=>({...t,module:'transfers'})),...dispatches.map(d=>({...d,tractor:d.vehicle.plate,module:'dispatches'}))];
  const data=rows.map(r=>{
    const found=docs.filter(d=>normalizedTrip(d.trip)===r.trip && d.tractor===r.tractor && (!d.trailer||!r.trailer||d.trailer===r.trailer));
    return {...r,...extras.get(r.runId+'/'+r.trip),link:found.length===1?{code:found[0].code,module:found[0].module}:null,ambiguous:found.length>1};
  });
  const search=String(q.q||'').trim().toLocaleLowerCase('pt-BR');
  const matches=data.filter(r=>(q.link!=='missing'||!r.link)&&[r.trip,r.origin,r.destination,r.tractor,r.trailer,r.driver,r.status,r.location].some(v=>v.toLocaleLowerCase('pt-BR').includes(search)));
  const page=Math.max(1,Math.trunc(Number(q.page)||1));
  const failedAfterLast=!!apisulAttempt&&apisulAttempt.status==='FAILED'&&(!apisulLast||apisulAttempt.createdAt>apisulLast.createdAt);
  return {rows:matches.slice((page-1)*30,page*30),total:matches.length,runs,last,unlinked:data.filter(r=>!r.link).length,configured:apisulConfigured()&&branch.code==='SSA',minutes:settings.apisulMinutes,stale:!last?.capturedAt||Date.now()-+last.capturedAt>settings.apisulMinutes*3*60000||(apisulConfigured()&&failedAfterLast)};
}
@Controller('tracking')
export class TrackingController {
  @Get() list(@Req() r:any,@Query() q:any){return trackingView(r.actor,q);}
  @Post('sync') sync(@Req() r:any){return syncTracking(r.actor);}
}

