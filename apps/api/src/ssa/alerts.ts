import {createHash} from 'node:crypto';
import {z} from 'zod';
import {db,transaction,Tx} from '../db';
import {Actor,can,authorize} from '../access';
import {audit} from '../ledger';
import {parse,ensure} from '../validation';
import {bahiaDay,facts} from './deadlines';
import {readSettings} from './settings';
import {Prisma} from '@prisma/client';
import {tracking} from './tracking-service';
import {assessAppointments} from './appointment-risk';
const clock=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const policySchema=z.object({enabled:z.boolean().default(true),roles:z.array(z.enum(['ADMIN','SUPERVISOR','OPERATOR','CHECKER','DISTRIBUTION','SCHEDULER','VIEWER'])).max(7).default(['ADMIN','SUPERVISOR']),
 userIds:z.array(z.uuid()).max(100).default([]),start:clock.default('00:00'),end:clock.default('23:59'),severities:z.array(z.enum(['critical','warning','info'])).default(['critical','warning','info']),
 intervalMinutes:z.number().int().min(1).max(60).default(5),pauseMinutes:z.number().int().min(1).max(1440).default(30),appointmentLeadMinutes:z.number().int().min(1).max(10080).default(120),escalationMinutes:z.number().int().min(1).max(1440).default(60)}).strict();
export async function alertPolicy(branch:string,tx:Tx=db){
 const [row,base]=await Promise.all([tx.setting.findUnique({where:{key:'ssa-alert-policy:'+branch}}),tx.setting.findUnique({where:{key:'ssa:'+branch}})]);
 const p=policySchema.parse(row?.value||{}),settings=base?.value as any;
 return {...p,...(settings?.alertRoles?{roles:settings.alertRoles}:{}),...(typeof settings?.alerts==='boolean'?{enabled:settings.alerts}:{})};
}
export async function saveAlertPolicy(a:Actor,input:unknown){
 authorize(a,'operational','approve');ensure(['ADMIN','SUPERADMIN'].includes(a.role),'Apenas administradores configuram alertas.');
 const p=parse(policySchema,input);
 return transaction(async tx=>{
  if(p.userIds.length){const n=await tx.user.count({where:{id:{in:p.userIds},active:true,OR:[{branchId:a.branchId},{branches:{some:{branchId:a.branchId}}}]}});ensure(n===p.userIds.length,'Destinatário indisponível na filial.');}
  await tx.setting.upsert({where:{key:'ssa-alert-policy:'+a.branchId},create:{key:'ssa-alert-policy:'+a.branchId,value:p},update:{value:p}});
  const baseKey='ssa:'+a.branchId,base=await tx.setting.findUnique({where:{key:baseKey}}),value={...(base?.value as object||{}),alerts:p.enabled,alertRoles:p.roles};
  await tx.setting.upsert({where:{key:baseKey},create:{key:baseKey,value},update:{value}});
  await audit(tx,a,'CONFIGURE','operational-alerts',a.branchId,{...p});return p;
 });
}
type Severity='critical'|'warning'|'info';
type Alert={key:string;fingerprint:string;title:string;message:string;link:string;severity:Severity;supervisorsOnly?:boolean};
export function withinAlertHours(start:string,end:string,now=new Date()){
 const time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Bahia',hour:'2-digit',minute:'2-digit'}).format(now);
 return start<=end?time>=start&&time<=end:time>=start||time<=end;
}
/** State and notifications commit together. Unchanged conditions never re-notify. */
export async function dispatchAlert(tx:Tx,branch:string,alert:Alert,now=new Date()){
 const policy=await alertPolicy(branch,tx);
 const base=await tx.setting.findUnique({where:{key:'ssa:'+branch}});
 if(!policy.enabled||(base?.value as any)?.alerts===false||!policy.severities.includes(alert.severity)||!withinAlertHours(policy.start,policy.end,now))return 0;
 const hash=createHash('sha256').update(alert.fingerprint).digest('hex');
 const changed=await tx.$queryRaw<{revision:number}[]>`INSERT INTO ssa_alert_states(branch_id,key,fingerprint) VALUES(${branch}::uuid,${alert.key},${hash})
  ON CONFLICT(branch_id,key) DO UPDATE SET fingerprint=excluded.fingerprint,revision=ssa_alert_states.revision+1,active=true,changed_at=now()
  WHERE NOT ssa_alert_states.active OR ssa_alert_states.fingerprint<>excluded.fingerprint RETURNING revision`;
 if(!changed.length)return 0;
 const users=await tx.user.findMany({where:{active:true,OR:[{branchId:branch},{branches:{some:{branchId:branch}}}],
  AND:[{OR:alert.supervisorsOnly?[{role:{in:['ADMIN','SUPERVISOR','SUPERADMIN']}}]:[{role:{in:policy.roles}},{id:{in:policy.userIds}}]}]},select:{id:true,name:true,email:true,branchId:true,role:true,mustChangePassword:true,permissions:true,preferences:true}});
 const recipients=users.filter(u=>can(u,'operational')&&u.role!=='MONITOR'&&(u.preferences as any)?.notifications?.enabled!==false);
 const key='ssa:'+alert.severity+':'+alert.key+':'+changed[0].revision;
 return (await tx.notification.createMany({data:recipients.map(u=>({branchId:branch,userId:u.id,key,title:alert.title,message:alert.message,link:alert.link})),skipDuplicates:true})).count;
}
const eventLabels:Record<string,string>={arrive:'Carreta chegou ao pátio',start:'Descarga iniciada',pause:'Descarga pausada',resume:'Descarga retomada',finish:'Descarga concluída',release:'Carreta liberada',discrepancy:'Divergência física registrada',appointment_created:'Agendamento cadastrado',appointment_changed:'Agendamento atualizado',priority:'Prioridade alterada',treatment:'Tratamento registrado'};
export async function eventAlert(tx:Tx,a:Actor,kind:string,seq:string,trip:string|null){
 if(!eventLabels[kind])return;
 await dispatchAlert(tx,a.branchId,{key:'event:'+seq,fingerprint:seq,title:eventLabels[kind],message:trip?'Viagem '+trip:'Consulte o registro operacional.',
  link:kind.startsWith('appointment')?'/operacional/agendamentos':kind==='treatment'?'/operacional/prioridades':'/operacional/descargas',severity:kind==='discrepancy'?'critical':'info'});
}
export async function operationalAlerts(branch:string,now=new Date()){
 const [settings,policy]=await Promise.all([readSettings(branch),alertPolicy(branch)]),day=bahiaDay(now);
 const alerts:Alert[]=[];
 const docs=await db.$queryRaw<any[]>(Prisma.sql`${facts(branch,day,7)} SELECT
  count(*) FILTER(WHERE NOT delivered AND NOT missing AND NOT historical_only AND days<0)::int overdue,
  count(*) FILTER(WHERE NOT delivered AND NOT missing AND NOT historical_only AND days=1)::int tomorrow,
  count(*) FILTER(WHERE NOT delivered AND NOT missing AND NOT historical_only AND days<=1 AND assignee_id IS NULL)::int unassigned,
  count(*) FILTER(WHERE NOT delivered AND NOT missing AND NOT historical_only AND occurrence ~* 'avaria|retida|falta com busca')::int occurrence FROM facts`);
 for(const key of ['overdue','tomorrow','unassigned','occurrence'])if(docs[0][key])alerts.push({key:'condition:'+key+':'+day,fingerprint:String(docs[0][key]),title:({overdue:'Documentos vencidos',tomorrow:'Documentos passaram a vencer amanhã',unassigned:'Documentos críticos sem responsável',occurrence:'Ocorrências críticas'} as any)[key],message:docs[0][key]+' documentos para acompanhamento.',link:'/operacional/documentos?filter='+key,severity:key==='tomorrow'?'warning':'critical'});
 const sessions=await db.$queryRaw<any[]>`SELECT trip,status,arrived_at,paused_at FROM ssa_unloading WHERE branch_id=${branch}::uuid AND status<>'released'`;
 for(const s of sessions){
  const waiting=['arrived','assigned','positioned'].includes(s.status)&&+now-+s.arrived_at>settings.waitMinutes*60000;
  const paused=s.status==='paused'&&s.paused_at&&+now-+s.paused_at>policy.pauseMinutes*60000;
  if(waiting||paused)alerts.push({key:'condition:yard:'+s.trip,fingerprint:waiting?'waiting':'paused',title:waiting?'Espera pela descarga excedida':'Pausa de descarga excedida',message:'Viagem '+s.trip,link:'/operacional/descargas?trip='+encodeURIComponent(s.trip),severity:'warning'});
 }
 const appointments=await db.$queryRaw<any[]>`SELECT id,window_start,window_end FROM ssa_appointments WHERE branch_id=${branch}::uuid AND status='confirmed' AND window_start<=${new Date(+now+policy.appointmentLeadMinutes*60000)} AND window_end>=${now}`;
 for(const a of appointments)alerts.push({key:'condition:appointment:'+a.id,fingerprint:a.window_start.toISOString()+a.window_end.toISOString(),title:'Agendamento próximo',message:'Janela confirmada próxima. Confira a disponibilidade da carga.',link:'/operacional/agendamentos?view=list',severity:'warning'});
 const riskRows=await db.$queryRaw<any[]>`SELECT a.id,a.status,a.window_start,a.window_end,jsonb_agg(jsonb_build_object('trip',f.trip,'stage',f.stage)) cargo
   FROM ssa_appointments a JOIN ssa_appointment_documents ad ON ad.appointment_id=a.id JOIN ssa_document_facts f ON f.id=ad.document_id
   WHERE a.branch_id=${branch}::uuid AND a.status='confirmed' AND a.window_end>=${now} GROUP BY a.id`;
 for(const a of await assessAppointments(branch,riskRows) as any[])if(a.risk===true)alerts.push({key:'condition:risk:'+a.id,fingerprint:a.window_end.toISOString(),title:'Agendamento em risco',message:a.riskReason,link:'/operacional/agendamentos?view=risk',severity:'critical'});
 for(let page=1;;page++){
  const positions=await tracking({branchId:branch},{page});
  for(const p of positions.rows)for(const label of p.alerts as string[])alerts.push({key:'condition:gps:'+p.trip+':'+label,
   fingerprint:label==='Previsão alterada'?String(p.eta):label==='Divergência com a base'?String(p.match):label,
   title:label,message:'Viagem monitorada '+p.trip+'. Consulte a fonte e o horário da última posição.',link:'/operacional/apisul?q='+encodeURIComponent(p.trip),severity:label==='Divergência com a base'?'critical':'warning'});
  if(!positions.hasMore)break;
 }
 const [source]=await db.$queryRaw<any[]>`SELECT max(reference_at) ref FROM data_import_batches WHERE branch_id=${branch}::uuid AND status='PUBLISHED' AND mode<>'historical'`;
 if(source.ref&&+now-+source.ref>settings.staleMinutes*60000)alerts.push({key:'condition:stale',fingerprint:source.ref.toISOString(),title:'Base operacional desatualizada',message:'Prazos calculados sobre o último retrato conhecido. Reconcilie os pendentes.',link:'/operacional/importacoes',severity:'warning'});
 const [failed]=await db.$queryRaw<any[]>`SELECT id,status FROM data_import_batches WHERE branch_id=${branch}::uuid ORDER BY created_at DESC LIMIT 1`;
 if(failed?.status==='FAILED')alerts.push({key:'condition:import',fingerprint:failed.id,title:'Falha de importação',message:'Confira as inconsistências do lote.',link:'/operacional/importacoes',severity:'warning'});
 const sync=await db.trackingRun.findFirst({where:{branchId:branch},orderBy:{createdAt:'desc'}});
 if(sync?.status==='FAILED')alerts.push({key:'condition:tracking',fingerprint:sync.id,title:'Falha na integração Apisul',message:'A última posição válida foi preservada.',link:'/operacional/apisul',severity:'warning'});
 await transaction(async tx=>{
  for(const a of alerts)await dispatchAlert(tx,branch,a,now);
  const keys=alerts.map(a=>a.key);
  await tx.$executeRaw`UPDATE ssa_alert_states SET active=false WHERE branch_id=${branch}::uuid AND key LIKE 'condition:%' AND active AND NOT (key=ANY(${keys}::text[]))`;
  // Escalate persistent critical conditions once per active revision.
  const stale=await tx.$queryRaw<any[]>`SELECT key,revision FROM ssa_alert_states WHERE branch_id=${branch}::uuid AND active AND key LIKE 'condition:%' AND changed_at<${new Date(+now-policy.escalationMinutes*60000)}`;
  for(const s of stale)await dispatchAlert(tx,branch,{key:'escalation:'+s.key+':'+s.revision,fingerprint:String(s.revision),title:'Escalonamento: pendência operacional persistente',message:'A condição '+s.key.split(':')[1]+' permanece sem resolução. Revisão da supervisão necessária.',link:'/operacional/prioridades',severity:'critical',supervisorsOnly:true},now);
 });
 return alerts.length;
}
