import { db } from '../db';
import { readSettings,Settings } from './settings';
import { matchTracking } from './tracking-service';

type Cargo={trip:string|null,stage:string|null};
type Window={status:string,window_start:Date|null,window_end:Date|null,cargo:Cargo[]};
const unknown=(reason:string)=>({risk:null,riskReason:reason,estimatedReady:null});
export function windowRisk(row:Window, arrivals:Map<string,Date>,settings:Settings,freeDocks:number,now=new Date()){
  if(row.status!=='confirmed' || !row.window_end) return unknown('Janela ainda não confirmada.');
  if(!row.cargo.length)return unknown('Sem documentos vinculados.');
  let latest=0;
  for(const cargo of row.cargo) {
    let start=+now,waiting=0,unload=0,checking=0;
    if(!cargo.stage){
      const eta=cargo.trip?arrivals.get(cargo.trip):null;
      if(!eta || +eta<+now)return unknown('Falta previsão válida para o destino final de um dos documentos.');
      start=eta.getTime();
    }
    if(cargo.stage==='paused')return unknown('Descarga pausada sem horário confirmado de retomada.');
    if(!cargo.stage||cargo.stage==='arrived')waiting=freeDocks>0?0:settings.yardMinutes;
    if(!['finished','checking','released'].includes(cargo.stage||''))unload=settings.unloadMinutes;
    if(cargo.stage!=='released')checking=settings.checkMinutes;
    latest=Math.max(latest,start+(waiting+unload+checking+settings.prepareMinutes+settings.driveMinutes)*60000);
  }
  return {risk:latest>+row.window_end,riskReason:`Estimativa até o fim da janela. Docas livres agora: ${freeDocks}. Premissas em minutos: espera ${settings.yardMinutes} quando todas estão ocupadas, descarga ${settings.unloadMinutes}, conferência ${settings.checkMinutes}, preparação ${settings.prepareMinutes}, trajeto ${settings.driveMinutes}.`,estimatedReady:new Date(latest)};
}
export async function appointmentAssessment(branch:string){
  const [settings,docs,positions,[yard]]=await Promise.all([readSettings(branch),
    db.$queryRaw<any[]>`SELECT trim(data->>'BB') trip,array_remove(array_agg(DISTINCT nullif(data->>'BC','')),NULL) tractors,
       array_remove(array_agg(DISTINCT nullif(data->>'BG',''))||array_agg(DISTINCT nullif(data->>'BH','')),NULL) trailers,
       array_remove(array_agg(DISTINCT nullif(data->>'BD','')),NULL) drivers,array_remove(array_agg(DISTINCT nullif(data->>'BF','')),NULL) lines
       FROM logistics_documents WHERE branch_id=${branch}::uuid AND active AND NOT missing AND NOT historical_only AND nullif(trim(data->>'BB'),'') IS NOT NULL AND nullif(data->>'Y','') IS NULL GROUP BY trim(data->>'BB')`,
    db.$queryRaw<any[]>`SELECT p.trip,p.tractor,p.trailer,p."observedAt",m.trip manual,extra.extra metadata
       FROM apisul_current_tracking p JOIN apisul_tracking_history r ON r.id=p."runId" LEFT JOIN ssa_tracking_matches m
       ON m.branch_id=p."branchId" AND m.tracking_trip=p.trip AND m.captured_at=r."capturedAt"
       LEFT JOIN ssa_tracking_current_detail extra ON extra.branch_id=p."branchId" AND extra.trip=p.trip AND extra.run_id=r.id
       WHERE p."branchId"=${branch}::uuid`,
    db.$queryRaw<{free:number}[]>`SELECT count(*)::int free FROM ssa_docks d WHERE d.branch_id=${branch}::uuid AND d.status='available'
       AND NOT EXISTS(SELECT 1 FROM ssa_unloading u WHERE u.dock_id=d.id AND u.status<>'released')
       AND NOT EXISTS(SELECT 1 FROM ssa_dock_reservations r WHERE r.dock_id=d.id AND r.ended_at IS NULL)`
  ]);
  const arrivals=new Map<string,Date>(),seen=new Set<string>();
  for(const p of positions){
    const {linkedTrip}=matchTracking(p,docs,p.manual);if(!linkedTrip)continue;
    if(seen.has(linkedTrip)){arrivals.delete(linkedTrip);continue;} seen.add(linkedTrip);
    if(p.metadata?.etaScope==='destination'&&p.metadata.eta&&p.observedAt&&Date.now()-+p.observedAt<=settings.apisulMinutes*180000)
      arrivals.set(linkedTrip,new Date(p.metadata.eta));
  }
  const now=new Date();
  return <T extends Window>(rows:T[]) => rows.map(row=>({...row,...windowRisk(row,arrivals,settings,yard.free,now)}));
}
export async function assessAppointments<T extends Window>(branch:string, rows:T[]){
  if(!rows.some(r=>r.status==='confirmed'))return rows.map(r=>({...r,...unknown('Janela ainda não confirmada.')}));
  return (await appointmentAssessment(branch))(rows);
}

