import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {cp,mkdir,mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {unloadingEstimate} from './unloading-estimate';
import { PrismaClient } from '@prisma/client';
const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Teste exige PostgreSQL local.');
const schema='ssa_completion_'+randomUUID().replaceAll('-','');url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const storage=await mkdtemp(path.join(tmpdir(),'patrus-evidence-test-'));process.env.STORAGE_PATH=storage;
const {db,transaction}=await import('../db');
const {extractAppointmentHints,appointmentSuggestions}=await import('./appointment-suggestions');
const {assignees,treat,saveAppointment}=await import('./care');
const {captureSnapshot,snapshotRecords}=await import('./history');
const {dispatchAlert,saveAlertPolicy,operationalAlerts,withinAlertHours}=await import('./alerts');
const {bahiaDay}=await import('./deadlines');
const {attach,evidence,listAttachments}=await import('./attachments');
const {saveCustomerRules}=await import('./customer-rules');
const {documents}=await import('./queries');
const {occurrenceAnalytics,saveOccurrenceCategories}=await import('./occurrences');
const {saveScheduledSummary,generatedSummaries}=await import('./summaries');
const {writeSettings}=await import('./settings');
let actor:any,operator:any,outsider:any,doc:string;
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{env:process.env,stdio:'pipe'});
 const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
 const other=await db.branch.create({data:{code:'FEC',name:'Feira',city:'Feira'}});
 const user=(username:string,role:string,branchId:string)=>db.user.create({data:{username,email:username+'@example.invalid',name:username,role,branchId,passwordHash:'disabled',mustChangePassword:false,permissions:{}}});
 actor=await user('supervisor','ADMIN',branch.id);operator=await user('operador','OPERATOR',branch.id);outsider=await user('outro','OPERATOR',other.id);
 await user('visualizador','VIEWER',branch.id);
 const data={E:'TEST-COMPLETION',F:'1',G:'RPS',AI:10,AG:4,AD:'Em Transferência',AE:'FEC',BB:'TEST-TRIP',AL:'Entrega Programada',BI:'Agendamento em 25/11/2026 às 10:30',W:bahiaDay()};
 const [row]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branch.id}::uuid,'TEST',${JSON.stringify(data)}::jsonb,now()) RETURNING id`;doc=row.id;
},60000);
afterAll(async()=>{if(/^ssa_completion_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();if(path.dirname(storage)===tmpdir()&&path.basename(storage).startsWith('patrus-evidence-test-'))await rm(storage,{recursive:true,force:true});});
it('consulta responsáveis da filial e exige supervisão para atribuir a outro usuário',async()=>{
 expect((await assignees(actor)).rows.map(u=>u.id)).toEqual(expect.arrayContaining([actor.id,operator.id]));
 expect((await assignees(actor)).rows.some(u=>u.id===outsider.id||u.role==='VIEWER')).toBe(false);
 await expect(treat(operator,{documents:[doc],status:'analysis',note:'Tratar',assigneeId:actor.id})).rejects.toThrow();
 await expect(treat(actor,{documents:[doc],status:'analysis',note:'Tratar',assigneeId:outsider.id})).rejects.toThrow('indisponível');
 await treat(actor,{documents:[doc],status:'analysis',note:'Priorizar descarga',assigneeId:operator.id});
});
it('calcula ritmo real descontando pausas e não gera progresso ou ETA sem evidência',()=>{
 const now=new Date('2026-11-25T12:00:00Z'),s={status:'unloading',expected:100,confirmed:40,started_at:new Date('2026-11-25T10:00:00Z'),arrived_at:new Date('2026-11-25T09:00:00Z'),paused_at:null,finished_at:null,pause_seconds:3600};
 expect(unloadingEstimate(s,now)).toMatchObject({volumesPerHour:40,activeSeconds:3600,estimatedFinish:new Date('2026-11-25T13:30:00Z'),yardMinutes:60});
 expect(unloadingEstimate({...s,status:'paused',paused_at:new Date('2026-11-25T11:30:00Z')},now).estimatedFinish).toBeNull();
 expect(unloadingEstimate({...s,confirmed:0},now).estimatedFinish).toBeNull();
});
it('sugere datas explícitas sem presumir ano, validar texto ambíguo ou confirmar agendamentos',async()=>{
 expect(extractAppointmentHints({BI:'Agendar 25/11 às 10h30'})[0]).toMatchObject({date:null,time:'10:30',requiresReview:true});
 expect(extractAppointmentHints({BI:'Agendado 31/02/2026 08:00'})[0].date).toBeNull();
 expect(extractAppointmentHints({BJ:'Entrega programada 25/11/2026 09:00'})[0].date).toBe('2026-11-25');
 expect((await appointmentSuggestions(actor.branchId)).items[0].id).toBe(doc);
 expect((await appointmentSuggestions(outsider.branchId)).total).toBe(0);
 expect(await db.$queryRaw<any[]>`SELECT id FROM ssa_appointments`).toHaveLength(0);
 await saveAppointment(actor,{documents:[doc],status:'needed'});
 expect((await appointmentSuggestions(actor.branchId)).total).toBe(0);
});
it('preserva retrato detalhado sem reconstruir o passado ou sobrescrever a primeira captura',async()=>{
 const day=bahiaDay();
 expect(await captureSnapshot(actor.branchId,{metrics:[{key:'open',value:999}],summary:'Teste'})).toMatchObject({created:true,day});
 await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AI}','99'::jsonb) WHERE id=${doc}::uuid`;
 expect(await captureSnapshot(actor.branchId,{metrics:[]})).toMatchObject({created:false});
 const result=await snapshotRecords(actor,{day,kind:'documents'});
 expect(result).toMatchObject({covered:true,total:1});expect(result.items[0]).toMatchObject({number:'TEST-COMPLETION',volumes:10});
 expect((await snapshotRecords(actor,{day,kind:'treatments'})).total).toBe(1);
 expect((await snapshotRecords(outsider,{day,kind:'documents'})).total).toBe(0);
 expect((await snapshotRecords(actor,{day:'2020-01-01'})).covered).toBe(false);
});
it('deduplica alertas transacionalmente e permite reaparecimento após mudança ou resolução',async()=>{
 const a={key:'condition:test',fingerprint:'first',title:'Teste',message:'Pendência',link:'/operacional/prioridades',severity:'critical' as const};
 expect(await transaction(tx=>dispatchAlert(tx,actor.branchId,a))).toBe(1);
 expect(await transaction(tx=>dispatchAlert(tx,actor.branchId,a))).toBe(0);
 expect(await transaction(tx=>dispatchAlert(tx,actor.branchId,{...a,fingerprint:'second'}))).toBe(1);
 await db.$executeRaw`UPDATE ssa_alert_states SET active=false WHERE branch_id=${actor.branchId}::uuid AND key=${a.key}`;
 expect(await transaction(tx=>dispatchAlert(tx,actor.branchId,{...a,fingerprint:'second'}))).toBe(1);
 await saveAlertPolicy(actor,{roles:['OPERATOR'],severities:['critical'],start:'00:00',end:'23:59'});
 expect(await transaction(tx=>dispatchAlert(tx,actor.branchId,{...a,fingerprint:'third'}))).toBe(1);
 expect(await db.notification.count({where:{userId:operator.id}})).toBe(1);
 await expect(saveAlertPolicy(operator,{})).rejects.toThrow();
 expect(withinAlertHours('22:00','06:00',new Date('2026-11-25T02:00:00Z'))).toBe(true);
 expect(withinAlertHours('22:00','06:00',new Date('2026-11-25T15:00:00Z'))).toBe(false);
});
it('alerta pausas excedidas e escalona sem repetir uma condição estável',async()=>{
 await saveAlertPolicy(actor,{roles:['ADMIN'],pauseMinutes:1,escalationMinutes:1});
 await db.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,confirmed,driver,tractor,trailers,paused_at,arrived_at) VALUES(${actor.branchId}::uuid,'PAUSA-TESTE','paused',10,1,1,'','','',now()-interval '2 minutes',now()-interval '3 hours')`;
 await operationalAlerts(actor.branchId);
 const n=await db.notification.count();await operationalAlerts(actor.branchId);expect(await db.notification.count()).toBe(n);
 await db.$executeRaw`UPDATE ssa_alert_states SET changed_at=now()-interval '2 minutes' WHERE key='condition:yard:PAUSA-TESTE' AND branch_id=${actor.branchId}::uuid`;
 await operationalAlerts(actor.branchId);expect(await db.notification.count()).toBeGreaterThan(n);
 const escalated=await db.notification.count();await operationalAlerts(actor.branchId);expect(await db.notification.count()).toBe(escalated);
});
it('armazena evidência privada com hash e rejeita arquivo falso, permissão e filial indevidas',async()=>{
 const file={originalname:'comprovante.pdf',buffer:Buffer.from('%PDF-1.7\nEvidência exclusiva de teste')} as any;
 const p={kind:'document',id:doc};
 const saved=await attach(actor,p,file);
 expect((await listAttachments(actor,p)).rows).toHaveLength(1);
 expect((await evidence(actor,saved.id)).content).toEqual(file.buffer);
 await expect(evidence(outsider,saved.id)).rejects.toThrow('filial');
 await expect(attach(outsider,p,file)).rejects.toThrow('filial');
 await expect(attach({...actor,role:'VIEWER'},p,file)).rejects.toThrow('permissão');
 await expect(attach(actor,p,{...file,buffer:Buffer.from('<script>invalid</script>')})).rejects.toThrow('PDF');
 expect(await db.$queryRaw<any[]>`SELECT id FROM ssa_attachments WHERE branch_id=${outsider.branchId}::uuid`).toHaveLength(0);
});
it('repete o backup agendado após uma falha e bloqueia repetição após sucesso',async()=>{
 const {runBackup}=await import('../jobs');
 const blocked=path.join(storage,'blocked-backup-directory');
 await writeFile(blocked,'fixture');
 const key='backup';
 await db.setting.upsert({where:{key},create:{key,value:{directory:blocked}},update:{value:{directory:blocked}}});
 try{
  const day='2026-11-27';
  const failed=await runBackup('BACKUP',undefined,undefined,day);
  expect(failed?.status).toBe('RUNNING');
  await expect.poll(async()=>(await db.jobRun.findUnique({where:{id:failed!.id}}))?.status,{timeout:15000}).toBe('FAILED');
  expect(await runBackup('BACKUP',undefined,undefined,day)).toBeNull();
  await db.jobRun.update({where:{id:failed!.id},data:{finishedAt:new Date(Date.now()-11*60000)}});
  await db.setting.update({where:{key},data:{value:{directory:path.join(storage,'scheduled-backups')}}});
  const retry=await runBackup('BACKUP',undefined,undefined,day);
  expect(retry?.status).toBe('RUNNING');
  await expect.poll(async()=>(await db.jobRun.findUnique({where:{id:retry!.id}}))?.status,{timeout:20000}).toBe('SUCCESS');
  expect(await runBackup('BACKUP',undefined,undefined,day)).toBeNull();
 }finally{await db.setting.deleteMany({where:{key}});}
},40000);
it('inclui evidências da torre no backup criptografado e verifica restauração em banco isolado',async()=>{
 const directory=path.join(storage,'backup-test'),env={...process.env,BACKUP_DIRECTORY:directory,BACKUP_ENCRYPTION_KEY:randomBytes(32).toString('base64'),APP_ENV:'development'};
 execFileSync(process.execPath,[path.resolve('../../scripts/backup.mjs')],{cwd:path.resolve('../..'),env,stdio:'pipe'});
 const backup=(await readdir(directory)).find(f=>f.endsWith('.pbackup'))!;expect(backup).toBeTruthy();
 const target=path.join(directory,backup);
 execFileSync(process.execPath,[path.resolve('../../scripts/verify-backup.mjs'),target],{cwd:path.resolve('../..'),env,stdio:'pipe'});
 const report=JSON.parse(await readFile(target+'.verified.json','utf8'));
 expect(report).toMatchObject({status:'verified',attachmentsVerified:1});
 expect(report.counts.ssa_attachments).toBe(1);
},120000);
it('atualiza banco anterior, preserva registros e restaura o backup pré-migração',async()=>{
 const root=path.resolve('../..');
 const prismaDirectory=path.join(root,'apps/api/prisma');
 const fixture=path.join(storage,'upgrade');
 const oldMigrations=path.join(fixture,'migrations');
 await mkdir(oldMigrations,{recursive:true});
 const oldSchema=path.join(fixture,'schema.prisma');
 await cp(path.join(prismaDirectory,'schema.prisma'),oldSchema);
 const source=path.join(prismaDirectory,'migrations');
 const baseline='202611260018_operational_evidence';
 for(const entry of await readdir(source,{withFileTypes:true})){
  if(entry.name==='migration_lock.toml'||entry.isDirectory()&&entry.name<=baseline)
   await cp(path.join(source,entry.name),path.join(oldMigrations,entry.name),{recursive:true});
 }
 const targetUrl=new URL(process.env.PATRUS_TEST_DATABASE_URL!);
 targetUrl.searchParams.set('schema','ssa_upgrade_'+randomUUID().replaceAll('-',''));
 const backupDirectory=path.join(fixture,'backups');
 const backupStorage=path.join(fixture,'storage');
 await mkdir(backupStorage);
 const env={...process.env,DATABASE_URL:targetUrl.toString(),BACKUP_DIRECTORY:backupDirectory,
  STORAGE_PATH:backupStorage,APP_ENV:'development'};
 const run=(...args:string[])=>execFileSync(process.execPath,args,{cwd:root,env,stdio:'pipe',timeout:60000});
 run('node_modules/prisma/build/index.js','migrate','deploy','--schema',oldSchema);
 const upgrade=new PrismaClient({datasourceUrl:targetUrl.toString()});
 try{
  const id=randomUUID(), captureId=randomUUID();
  const b=await upgrade.branch.create({data:{code:'SSA',name:'Filial anterior',city:'Salvador'}});
  await upgrade.$executeRaw`INSERT INTO job_runs(id,kind,status,message) VALUES(${id}::uuid,'BACKUP','SUCCESS','Backup anterior')`;
  await upgrade.$executeRaw`INSERT INTO apisul_tracking_history(id,"branchId",source,"sourceVersion",status)
    VALUES(${captureId}::uuid,${b.id}::uuid,'APISUL','captura-anterior','SUCCESS')`;
  run('scripts/migrate-db.mjs');
  expect(await upgrade.jobRun.findUnique({where:{id}})).toMatchObject({status:'SUCCESS',scheduledDay:null});
  expect(await upgrade.trackingRun.findUnique({where:{id:captureId}})).toMatchObject({
   sourceVersion:'captura-anterior',captureOrigin:null,
  });
  const files=(await readdir(backupDirectory)).filter(name=>name.endsWith('.pbackup'));
  expect(files).toHaveLength(1);
  const backup=path.join(backupDirectory,files[0]);
  run('scripts/verify-backup.mjs',backup);
  expect(JSON.parse(await readFile(backup+'.verified.json','utf8'))).toMatchObject({
   status:'verified',counts:{branches:1,job_runs:1,apisul_tracking_history:1,_prisma_migrations:18},
  });
 }finally{await upgrade.$disconnect();}
},120000);
it('aplica regra de cliente sem reduzir urgência de prazo e respeita desativação, papel e filial',async()=>{
 await db.$executeRaw`UPDATE logistics_documents SET data=data||' {"O":"00123456000199","BG":"ABC-1D23","W":"2099-01-01"}'::jsonb WHERE id=${doc}::uuid`;
 const rule={party:'recipient',document:'00123456000199',priority:'P1',reason:'Cliente exige prioridade validada',cargo:'Prioridade',operation:'B2B',channel:'Industrial',active:true};
 await saveCustomerRules(actor,{rules:[rule],vehicles:[{plate:'abc1d23',base:'SSA'}]});
 expect((await documents(actor.branchId,{id:doc})).items[0]).toMatchObject({priority:'P1',customerRuleReason:rule.reason,vehicleBase:'SSA',cargo:'Prioridade',operation:'B2B',channel:'Industrial'});
 await expect(saveCustomerRules(operator,{rules:[rule]})).rejects.toThrow('permissão');
 await expect(saveCustomerRules(actor,{rules:[rule,rule]})).rejects.toThrow('duplicadas');
 await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{W}','"2020-01-01"'::jsonb) WHERE id=${doc}::uuid`;
 expect((await documents(actor.branchId,{id:doc})).items[0].priority).toBe('P0');
 await saveCustomerRules(actor,{rules:[{...rule,active:false}]});
 expect((await documents(actor.branchId,{id:doc})).items[0].customerRuleReason).toBeNull();
});
it('categoriza ocorrências sem substituir descrição original e calcula resolução só com evidência',async()=>{
 await saveOccurrenceCategories(actor,{rules:[{original:'Entrega Programada',category:'Agendamento'}]});
 expect((await occurrenceAnalytics(actor.branchId,'category')).rows[0]).toMatchObject({label:'Agendamento',documents:1,resolutionHours:null});
 await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AM}',to_jsonb(to_char((now()-interval '2 hours') AT TIME ZONE 'America/Bahia','YYYY-MM-DD"T"HH24:MI:SS'))) WHERE id=${doc}::uuid`;
 await treat(actor,{documents:[doc],status:'resolved',note:'Tratamento concluído'});
 const result=await occurrenceAnalytics(actor.branchId);
 expect(result.rows[0]).toMatchObject({label:'Entrega Programada',resolved:1});expect(result.rows[0].resolutionHours).toBeCloseTo(2,1);
 expect((await occurrenceAnalytics(outsider.branchId)).rows).toEqual([]);
 await expect(saveOccurrenceCategories(operator,{rules:[]})).rejects.toThrow('permissão');
});
it('preserva resumos por horário sem sobrescrever o registro e permite desativar prioridades automáticas',async()=>{
 await saveScheduledSummary(actor.branchId,'06:00','Primeiro retrato real');await saveScheduledSummary(actor.branchId,'06:00','Tentativa de substituição');
 await saveScheduledSummary(actor.branchId,'14:00','Segundo retrato real');
 const result=await generatedSummaries(actor.branchId,bahiaDay());
 expect(result.rows.map(r=>r.scheduledTime)).toEqual(['06:00','14:00']);expect(result.rows[0].summary).toBe('Primeiro retrato real');
 expect((await generatedSummaries(outsider.branchId,bahiaDay())).rows).toHaveLength(0);
 await writeSettings(actor,{priorityEnabled:false,summaryTimes:['06:00','14:00','22:00']});
 expect((await documents(actor.branchId,{id:doc})).items[0].priority).toBe('P3');
});
