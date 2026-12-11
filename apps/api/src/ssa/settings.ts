import { z } from 'zod';
import { db, transaction } from '../db';
import { audit } from '../ledger';
import { Actor } from '../access';
import { parse } from '../validation';

const interval = z.number().int().min(1).max(1440);
const points = z.number().int().min(0).max(1000);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const tvPanelIds=['summary','tower','tracking','docks','deadlines','priorities','productivity'] as const;
const tvPanel=z.enum(tvPanelIds);
export const settingsSchema=z.object({
  syncMinutes:interval, apisulMinutes:z.union([z.literal(5),z.literal(10),z.literal(15),z.literal(30),z.literal(60)]),
  staleMinutes:interval, waitMinutes:interval, yardMinutes:z.number().int().min(0).max(1440),
  unloadMinutes:interval, checkMinutes:interval, prepareMinutes:interval, driveMinutes:z.number().int().min(0).max(1440),
  deadlineHorizon:z.union([z.literal(7),z.literal(15),z.literal(30)]),snapshotTime:clock,summaryTime:clock,
  summaryTimes:z.array(clock).max(8).default([]),
  priorityEnabled:z.boolean().default(true),
  tvSeconds:z.number().int().min(5).max(120).default(15),
  tvPanels:z.array(tvPanel).min(1).max(8).refine(v=>new Set(v).size===v.length,'Não repita painéis.').default([...tvPanelIds]),
  tvPanelSeconds:z.partialRecord(tvPanel,z.number().int().min(5).max(120)).default({}),
  tvHideEmpty:z.boolean().default(false),
  tvIncludeDistributed:z.boolean().default(false),
  alerts:z.boolean(), alertRoles:z.array(z.enum(['ADMIN','SUPERVISOR','OPERATOR','CHECKER','DISTRIBUTION','SCHEDULER','VIEWER'])).max(7),
  overdue:points,today:points,tomorrow:points,appointment:points,risk:points,day2:points,wait:points,occurrence:points,
}).strict();
export type Settings=z.infer<typeof settingsSchema>;
export function defaults():Settings {
  const number=(key:string, fallback:number)=>Number(process.env[key]||fallback);
  return settingsSchema.parse({syncMinutes:number('OPERATIONAL_SYNC_INTERVAL_MINUTES',30),apisulMinutes:number('APISUL_SYNC_INTERVAL_MINUTES',30),
    staleMinutes:number('WAREHOUSE_STALE_DATA_WARNING_MINUTES',120),waitMinutes:120,yardMinutes:60,unloadMinutes:120,checkMinutes:30,prepareMinutes:30,driveMinutes:0,
    deadlineHorizon:number('OPERATIONAL_DEADLINE_LOOKAHEAD_DAYS',7),snapshotTime:process.env.DAILY_SNAPSHOT_TIME||'23:59',summaryTime:'07:00',
    summaryTimes:(process.env.OPERATIONAL_SUMMARY_TIMES||'').split(',').map(s=>s.trim()).filter(Boolean),
    priorityEnabled:process.env.OPERATIONAL_PRIORITY_ENABLED!=='false',
    tvSeconds:number('OPERATIONAL_TV_SECONDS',15),
    alerts:true,alertRoles:['SUPERVISOR','ADMIN'],overdue:100,today:80,tomorrow:60,appointment:90,risk:120,day2:30,wait:25,occurrence:40});
}
function storedSettings(value: unknown) {
 const stored = {...(value as Partial<Settings>)};
 const panels = stored.tvPanels?.filter(id => String(id) !== 'appointments');
 if (panels) stored.tvPanels = panels.length ? panels : [...tvPanelIds];
 if (stored.tvPanelSeconds) {
   stored.tvPanelSeconds = Object.fromEntries(Object.entries(stored.tvPanelSeconds).filter(([id]) => id !== 'appointments'));
 }
 return stored;
}
export async function readSettings(branch:string):Promise<Settings>{
 const row=await db.setting.findUnique({where:{key:'ssa:'+branch}});
 return settingsSchema.parse({...defaults(),...storedSettings(row?.value)});
}
export async function writeSettings(actor:Actor,input:unknown){
 const partial=parse(settingsSchema.partial(),input);
 return transaction(async tx=>{
   const key='ssa:'+actor.branchId, row=await tx.setting.findUnique({where:{key}});
   const value=settingsSchema.parse({...defaults(),...storedSettings(row?.value),...partial});
   await tx.setting.upsert({where:{key},create:{key,value},update:{value}});
   await audit(tx,actor,'UPDATE','operational',actor.branchId,value,row?.value);
   return value;
 });
}

