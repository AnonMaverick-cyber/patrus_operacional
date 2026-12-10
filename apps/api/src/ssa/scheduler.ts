import {db} from '../db';
import {dashboard} from './dashboard';
import {readSettings} from './settings';
import {bahiaDay} from './deadlines';
import {alertPolicy,operationalAlerts} from './alerts';
import {captureSnapshot} from './history';
import {saveScheduledSummary} from './summaries';
import {runSchedulingAutomation} from './scheduling-automation';

export async function towerJobs() {
  const branch=await db.branch.findUnique({where:{code:'SSA'}});
  if(!branch?.active)return;
  await runSchedulingAutomation(branch.id).catch(error => console.error('Falha no job de automações de agendamento.', error?.code));
  const id=branch.id, day=bahiaDay(), settings=await readSettings(id);
  const policy=await alertPolicy(id),alertKey='ssa-last-alert-check:'+id;
  const lastAlert=await db.setting.findUnique({where:{key:alertKey}});
  if(Date.now()-Number(lastAlert?.value||0)>=policy.intervalMinutes*60000){
    await operationalAlerts(id);
    await db.setting.upsert({where:{key:alertKey},create:{key:alertKey,value:Date.now()},update:{value:Date.now()}});
  }
  const time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bahia',hour:'2-digit',minute:'2-digit'}).format(new Date());
  const hasReference=await db.$queryRaw<{ok:boolean}[]>`SELECT EXISTS(SELECT FROM data_import_batches WHERE branch_id=${id}::uuid AND status='PUBLISHED' AND mode<>'historical') ok`;
  if(!hasReference[0].ok)return;
  const schedules=[...new Set([settings.summaryTime,...settings.summaryTimes])];
  const pendingSummaries:string[]=[];
  for(const at of schedules)if(time>=at&&!await db.setting.findUnique({where:{key:'ssa-summary:'+id+':'+day+':'+at}}))pendingSummaries.push(at);
  const timedSummary=pendingSummaries.length>0;
  const snapshot=process.env.DAILY_SNAPSHOT_ENABLED!=='false' && time>=settings.snapshotTime &&
    !(await db.$queryRaw<any[]>`SELECT 1 FROM ssa_daily_snapshots WHERE branch_id=${id}::uuid AND day=${day}::date`).length;
  const key='ssa-last-reconcile:'+id, previous=await db.setting.findUnique({where:{key}});
  const reconcile=process.env.OPERATIONAL_SYNC_ENABLED!=='false' && Date.now()-Number(previous?.value||0)>=settings.syncMinutes*60000;
  if(!snapshot&&!timedSummary&&!reconcile)return;
  const d=await dashboard(id);
  if(snapshot)await captureSnapshot(id,d);
  for(const at of pendingSummaries)await saveScheduledSummary(id,at,d.summary);
  if(!reconcile)return;
  await db.setting.upsert({where:{key},create:{key,value:Date.now()},update:{value:Date.now()}});
}
