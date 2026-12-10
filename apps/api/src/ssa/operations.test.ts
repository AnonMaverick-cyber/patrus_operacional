import { beforeAll, afterAll, describe, it,expect,vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';

const url=new URL(process.env.DATABASE_URL!);
const schema='ssa_ops_test_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);
process.env.DATABASE_URL=url.toString();
const {db,transaction}=await import('../db');
const {publishPositions,trackingView}=await import('../tracking');
const {changeDock,unloading,yard}=await import('./yard');
const {appointmentHistory,appointments,saveAppointment,treatments,treat,overridePriority}=await import('./care');
const {positions,tracking,matchTracking,manualMatch}=await import('./tracking-service');
const {SsaOperationsController}=await import('./operations-controller');
let actor:any,ids:string[]=[];
const trip='2026/0001-11',other='2026/0002-30';
beforeAll(async()=>{
 const m=spawnSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:process.cwd(),env:process.env,encoding:'utf8'});
 if(m.status!==0)throw Error(m.stdout+m.stderr);
 const branch=await db.branch.create({data:{name:'Salvador',city:'Salvador',code:'SSA'}});
 actor=await db.user.create({data:{username:'checker',email:'checker@example.invalid',name:'Teste',role:'ADMIN',branchId:branch.id,passwordHash:'disabled',active:true,mustChangePassword:false},include:{branch:true}});
 for(const [n,t,volumes] of [[1,trip,2],[2,trip,3],[3,other,2]]){
   const data={BB:t,AI:volumes,E:String(n),BC:'AAA1A23',BG:'BBB2B34',BH:'CCC3C45',BD:'Motorista',BF:'Linha'};
   const [d]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at)
     VALUES(${branch.id}::uuid,${String(n)},${JSON.stringify(data)}::jsonb,now()) RETURNING id`;
   ids.push(d.id);
 }
},60000);
afterAll(async()=>{
 if(!/^ssa_ops_test_[a-f0-9]{32}$/.test(schema))throw Error('Schema inválido.');
 await db.$executeRawUnsafe('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE');
 await db.$disconnect();
});
const action=(action:string,opts:Record<string,unknown>={},supervise=true,key=randomUUID())=>unloading(actor,{trip,action,...opts},key,supervise);
describe('Pátio e conferência em PostgreSQL',()=>{
 it('reserva doca uma vez, congela o manifesto, elimina repetição e exige conciliação de faltas',async()=>{
   const dock=await changeDock(actor,{name:'Doca A'});
   expect(await action('arrive')).toMatchObject({expected:5,status:'arrived'});
   await action('arrive',{trip:other});
   const colleague=await db.user.create({data:{branchId:actor.branchId,name:'Segundo supervisor',
     username:'second-supervisor',email:'second-supervisor@example.invalid',role:'SUPERVISOR',
     passwordHash:'disabled',mustChangePassword:false}});
   const attempts=await Promise.allSettled([action('assign',{dockId:dock.id}),
     unloading(colleague,{action:'assign',dockId:dock.id,trip:other},randomUUID(),true)]);
   expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
   if(attempts[0].status==='rejected'){const next=await changeDock(actor,{name:'Doca B'});await action('assign',{dockId:next.id});}
   await action('position');await action('start',{checker:'Equipe A',team:'Turno A'});
   await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AI}','99'::jsonb) WHERE id=${ids[0]}::uuid`;
   const key=randomUUID();const volume=await action('volume',{quantity:1,scan:'volume-001'},false,key);
   expect(await action('volume',{quantity:1,scan:'volume-001'},false,key)).toEqual(volume);
   await expect(action('volume',{quantity:1,scan:'volume-001'})).rejects.toThrow('já registrado');
   await expect(action('volume',{quantity:1,scan:'1'.repeat(44)})).rejects.toThrow('Chave fiscal');
   await action('pause',{note:'Troca de turno'});await expect(action('volume',{quantity:1})).rejects.toThrow();
   await action('resume');await action('volume',{quantity:3});
   await expect(action('finish')).rejects.toThrow('faltantes');
   await action('discrepancy',{kind:'missing',quantity:1,note:'Conferido'});
   await action('discrepancy',{kind:'damage',quantity:1,note:'Avaria conferida'});
   await expect(action('finish',{note:'Conferido',withReservations:true},false)).rejects.toThrow('supervisão');
   await action('finish',{note:'Conferido',withReservations:true});await action('check');
   await action('release',{note:'Conferido',withReservations:true});
   const snapshot=await yard(actor) as any;
   expect(snapshot.sessions.find((s:any)=>s.trip===trip)).toMatchObject({expected:5,confirmed:4,progress:80,discrepancies:2,status:'released'});
 });
 it('compartilha a consulta SSE e propaga eventos para as conexões da mesma filial',async()=>{
   const query=vi.spyOn(db,'$queryRaw');
   const clients=Array.from({length:2},()=>{
     const res:any=new EventEmitter(),messages:string[]=[];
     res.set=()=>{};res.flushHeaders=()=>{};res.write=(s:string)=>messages.push(s);
     res.end=()=>res.emit('close');
     return {res,messages};
   });
   try{
     await Promise.all(clients.map(({res})=>new SsaOperationsController()
       .events({actor,session:{id:'',expiresAt:new Date(Date.now()+10000)}},res)));
     expect(query).toHaveBeenCalledTimes(1);
     const begin=Date.now();await changeDock(actor,{name:'Doca SSE'});
     await expect.poll(()=>clients.map(({messages})=>messages.filter(m=>m.includes('event: update')).length),
       {interval:40,timeout:2000}).toEqual([2,2]);
     expect(clients[0].messages.at(-1)).toContain('"operations"');
     expect(Date.now()-begin).toBeLessThan(2000);
   }finally{for(const {res} of clients)res.emit('close');query.mockRestore();}
 });
});
describe('Agendamentos, responsabilidade e prioridade',()=>{
 it('valida janela, agrupa documentos e audita reagendamento e cancelamento',async()=>{
   const documents=ids.slice(0,2);
   await expect(saveAppointment(actor,{documents,status:'confirmed'})).rejects.toThrow('janela');
   const {id}=await saveAppointment(actor,{documents,status:'pending'});
   await saveAppointment(actor,{status:'confirmed',windowStart:'2026-11-24T08:00:00-03:00',windowEnd:'2026-11-24T09:00:00-03:00'},id);
   const {rows}=await appointments(actor) as any;
   expect(rows).toHaveLength(1);expect(rows[0].documents).toHaveLength(2);
   expect(rows[0].confirmed_at).toBeTruthy();
   const later={windowEnd:'2026-11-24T10:00:00-03:00'};
   await expect(saveAppointment(actor,later,id)).rejects.toThrow('motivo');
   await saveAppointment(actor,{...later,rescheduleReason:'Cliente estendeu a janela'},id);
   expect((await appointmentHistory(actor,id)).rows).toEqual(expect.arrayContaining([
     expect.objectContaining({previous_end:'2026-11-24T12:00:00.000Z',window_end:'2026-11-24T13:00:00.000Z',reason:'Cliente estendeu a janela'}),
   ]));
   await saveAppointment(actor,{status:'reschedule'},id);await saveAppointment(actor,{status:'cancelled'},id);
   expect((await appointments(actor) as any).rows[0].status).toBe('cancelled');
   await treat(actor,{documents,status:'analysis',note:'Priorizar no turno atual'});
   expect((await treatments(actor,ids[0]) as any).rows[0].status).toBe('analysis');
   await overridePriority(actor,{trip,priority:'P1',note:'Agendamento próximo'});
 });
 it('mostra no mês registros de todos os dias além do limite de paginação', async () => {
   await db.$executeRaw`WITH seeded AS (
     INSERT INTO ssa_appointments(branch_id,status,window_start,window_end,user_id)
     SELECT ${actor.branchId}::uuid,'pending',t,t+interval '1 hour',${actor.id}::uuid
     FROM generate_series('2026-12-01 08:00:00-03'::timestamptz,'2026-12-01 09:40:00-03'::timestamptz,interval '1 minute') t
     RETURNING id
   ) INSERT INTO ssa_appointment_documents(appointment_id,document_id)
     SELECT id,${ids[0]}::uuid FROM seeded`;
   await saveAppointment(actor,{documents:[ids[0]],status:'pending',
     windowStart:'2026-12-02T08:00:00-03:00',windowEnd:'2026-12-02T09:00:00-03:00'});
   const from='2026-12-01T00:00:00-03:00', to='2026-12-03T00:00:00-03:00';
   expect(await appointments(actor,{calendar:'true',from,to})).toMatchObject({
     total:102, rows:[], days:[{day:'2026-12-01',total:101},{day:'2026-12-02',total:1}],
   });
   expect(await appointments(actor,{day:'2026-12-01',page:2})).toMatchObject({total:101,rows:[expect.anything()]});
 });
});
describe('Conciliação Apisul',()=>{
 it('publica a captura completa, retira viagens ausentes e preserva extras e histórico',async()=>{
   const base={destination:'SSA',tractor:'AAA1A23',location:'Teste',eta:'2026-12-01T12:00:00-03:00',etaScope:'destination',nextStop:'Parada intermediária',distanceScope:'destination',distanceKm:120};
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','first',new Date(),[{...base,trip:'AUTO-1'},{...base,trip:'AUTO-2'}]));
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','second',new Date(),[{...base,trip:'AUTO-2'}]));
   expect(await db.$queryRaw<any[]>`SELECT id FROM ssa_tracking_events WHERE branch_id=${actor.branchId}::uuid AND tracking_trip='AUTO-2'`).toHaveLength(1);
   const result=await trackingView(actor);
   expect(result.rows.filter((r:any)=>r.trip.startsWith('AUTO-'))).toHaveLength(1);
   expect(result.rows.find((r:any)=>r.trip==='AUTO-2')).toMatchObject({nextStop:base.nextStop,eta:base.eta,etaScope:'destination',observedAt:null});
   expect(await db.$queryRaw<any[]>`SELECT id FROM ssa_tracking_events WHERE branch_id=${actor.branchId}::uuid AND tracking_trip='AUTO-1'`).toHaveLength(1);
   await expect(transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','invalid',new Date(),[{...base,trip:'AUTO-3',destination:'REC'}]))).rejects.toThrow('fora de SSA');
   expect(await db.trackingPosition.count({where:{trip:'AUTO-2'}})).toBe(1);
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','empty',new Date(),[]));
   expect(await db.trackingPosition.count({where:{trip:{startsWith:'AUTO-'}}})).toBe(0);
 });
 it('prioriza viagem, sinaliza conflito e exige confirmação de identificação apenas pela placa',()=>{
   const entry={trip,tractors:['AAA1A23'],drivers:['Único'],trailers:[],lines:[]};
   const r={trip,tractor:'AAA1A23',trailer:''};
   expect(matchTracking(r,[entry]).match).toBe('confirmed');
   expect(matchTracking({...r,trip:other},[entry]).match).toBe('unmatched');
   expect(matchTracking({...r,trip:''},[entry]).match).toBe('probable');
   expect(matchTracking({...r,trip:''},[entry,{...entry,trip:other}]).match).toBe('conflict');
   expect(matchTracking({trip:'@TRACK/plate-only',tractor:'AAA1A23',trailer:'BBB2B34'},[{...entry,tractors:['AAA-1A23'],trailers:['BBB2-B34']}]).match).toBe('probable');
 });
 it('preserva última posição e separa ETA intermediária, GPS desatualizado e descarga',async()=>{
   const row={trip,tractor:'AAA1A23',trailer:'BBB2B34',destination:'SSA',location:'Guarulhos/SP',observedAt:'2026-01-01T00:00:00Z',eta:'2026-01-01T05:00:00Z',etaScope:'next_stop',distanceScope:'next_stop',distanceKm:20,progress:99};
   await positions(actor,{rows:[row]});await positions(actor,{rows:[{...row,trip:other}]});
   await expect(positions(actor,{rows:[row,{...row}]})).rejects.toThrow('duplicada');
   const {rows}=await tracking(actor);expect(rows).toHaveLength(2);
   expect(rows.find((r:any)=>r.trip===trip)).toMatchObject({match:'confirmed',location:'Guarulhos/SP',etaScope:'next_stop',gpsStale:true});
   expect(rows[0].alerts).not.toContain('Próxima de Salvador');
   await manualMatch(actor,{trip,trackingTrip:trip,note:'Validado na origem'});expect((await tracking(actor)).rows.find((r:any)=>r.trip===trip)?.match).toBe('manual');
 });
 it('mantém GPS válido quando a consulta por placa falha e atualiza painéis por SSE',async()=>{
   const {lastEvent}=await import('./operations-controller');const cursor=await lastEvent(actor.branchId);
   const row={trip:'FLEET-GPS',tractor:'AAA1A23',trailer:'BBB2B34',destination:'SSA',location:'Localização válida',latitude:-12.9,longitude:-39.9,observedAt:new Date(Date.now()-60000).toISOString(),gpsPlate:'BBB2B34',gpsSource:'VisaoFrota',gpsStatus:'ok'};
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','gps-first',new Date(),[row]));
   expect(await lastEvent(actor.branchId)).not.toBe(cursor);
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','gps-missing',new Date(),[{trip:row.trip,tractor:row.tractor,trailer:row.trailer,destination:'SSA',location:'Outra posição textual da grade logística',gpsStatus:'not_found',distanceKm:66}]));
   expect((await tracking(actor)).rows.find((r:any)=>r.trip===row.trip)).toMatchObject({latitude:row.latitude,longitude:row.longitude,gpsPlate:row.gpsPlate,gpsStatus:'not_found',location:row.location,distanceKm:66});
   await expect(transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','bad-gps',new Date(),[{...row,latitude:999}]))).rejects.toThrow('Coordenadas');
   await expect(transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','bad-plate',new Date(),[{...row,gpsPlate:'ZZZ9Z99'}]))).rejects.toThrow('não pertence');
   await transaction(tx=>publishPositions(tx,actor.branchId,'APISUL','changed-vehicle',new Date(),[{trip:row.trip,tractor:row.tractor,trailer:'CCC3C45',destination:'SSA',gpsStatus:'not_found'}]));
   expect((await tracking(actor)).rows.find((r:any)=>r.trip===row.trip).latitude).toBeUndefined();
 });
});
it('reserva doca antecipadamente, impede concorrência e consome somente a reserva da própria viagem',async()=>{
 const {reserveDock,cancelReservation}=await import('./dock-planning');
 const unknown={BB:'PLAN-UNKNOWN',AI:null,E:'PLAN-UNKNOWN',AD:'Em Transferência'};
 await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,'PLAN-UNKNOWN',${JSON.stringify(unknown)}::jsonb,now())`;
 await expect(unloading(actor,{trip:'PLAN-UNKNOWN',action:'arrive'},randomUUID(),true)).rejects.toThrow('sem quantidade prevista');
 expect((await yard(actor)).sessions.some(s=>s.trip==='PLAN-UNKNOWN')).toBe(false);
 const names=['PLAN-1','PLAN-2'];
 for(const name of names){const data={BB:name,AI:2,E:name,BC:'TST1A23',BD:'Conferente não exibido na TV',AD:'Em Transferência'};await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,${name},${JSON.stringify(data)}::jsonb,now())`;}
 const dock=await changeDock(actor,{name:'Reserva antecipada'});
 const attempts=await Promise.allSettled(names.map(trip=>reserveDock(actor,{trip,dockId:dock.id,note:'Prioridade confirmada pela supervisão'})));
 expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1);
 const current=(await yard(actor)).docks.find(d=>d.id===dock.id);expect(current.status).toBe('reserved');expect(current.trip).toBeNull();
 await expect(changeDock(actor,{status:'maintenance'},dock.id)).rejects.toThrow();
 for(const trip of names)await unloading(actor,{trip,action:'arrive'},randomUUID(),true);
 const otherTrip=names.find(n=>n!==current.reserved_trip)!;
 await expect(unloading(actor,{trip:otherTrip,action:'assign',dockId:dock.id},randomUUID(),true)).rejects.toThrow('reservada');
 const {reorderQueue}=await import('./dock-planning');
 const waiting=(await yard(actor)).sessions.filter(s=>s.status==='arrived').map(s=>s.trip).reverse();
 await reorderQueue(actor,{trips:waiting,note:'Conferência dos prazos do próximo turno'});
 expect((await yard(actor)).sessions.find(s=>s.trip===waiting[0]).queue_position).toBe(1);
 await expect(reorderQueue(actor,{trips:waiting.slice(1),note:'Fila desatualizada'})).rejects.toThrow('fila mudou');
 await unloading(actor,{trip:current.reserved_trip,action:'assign',dockId:dock.id},randomUUID(),true);
 expect((await yard(actor)).docks.find(d=>d.id===dock.id).reservation_id).toBeNull();
 const second=await changeDock(actor,{name:'Reserva cancelável'}),reservation=await reserveDock(actor,{trip:otherTrip,dockId:second.id,note:'Reserva conferida na operação'});
 await expect(cancelReservation({...actor,branchId:randomUUID()},reservation.id,{note:'Filial não autorizada'})).rejects.toThrow();
 await cancelReservation(actor,reservation.id,{note:'Reorganização do próximo turno'});expect((await yard(actor)).docks.find(d=>d.id===second.id).status).toBe('available');
});
it('TV contém viagens reais e progresso sem expor motorista, cliente ou tratamento',async()=>{
 const {television}=await import('./dashboard');const view=await television(actor.branchId),serialized=JSON.stringify(view);
 expect(view.sections).toHaveLength(8);expect(view.sections.some(s=>s.title.includes('prioridades'))).toBe(true);expect(serialized).not.toContain('Conferente não exibido na TV');expect(serialized).not.toContain('Motorista');
 expect(view.sections.map(s=>s.id)).toEqual(['summary','tower','tracking','docks','deadlines','appointments','priorities','productivity']);
 expect(view.sections.every(s=>typeof s.scope==='string')).toBe(true);
 expect(view.sections.find(s=>s.id==='tower')!.rows.some(r=>r.label===trip)).toBe(true);
 expect(view.sections.find(s=>s.id==='productivity')!.rows.find(r=>r.label==='Carretas finalizadas no Benner')!.value).toBe('Sem base do dia');
 expect(view.sections.find(s=>s.id==='productivity')!.rows.find(r=>r.label==='Volumes conferidos nas descargas concluídas')!.value).toBe(4);
 expect(view.seconds).toBe(15);
 expect(view.fleet.length).toBe(view.sections.find(s=>s.id==='tower')!.rows.length);
 expect(view.metrics.find(m=>m.key==='trips')!.value).toBe(view.fleet.length);
 expect(view.charts.stages.reduce((n,r)=>n+r.value,0)).toBe(view.fleet.length);
 const {writeSettings}=await import('./settings');
 await writeSettings(actor,{tvSeconds:30});expect((await television(actor.branchId)).seconds).toBe(30);
 await expect(writeSettings(actor,{tvSeconds:121})).rejects.toThrow();
});


it('conta a primeira finalização Benner por viagem e dia em Salvador',async()=>{
 const {dailyBennerFinalizations}=await import('./dashboard');
 const read=async(day:string)=>(await dailyBennerFinalizations(actor.branchId,day))[0].finalizedTrips;
 const add=async(reference:string,rows:[string,string][],status='PUBLISHED')=>{
   const id=randomUUID();
   await db.$executeRaw`INSERT INTO data_import_batches(id,branch_id,actor_id,filename,extension,file_hash,mode,reference_at,status)
     VALUES(${id}::uuid,${actor.branchId}::uuid,${actor.id}::uuid,'teste.xlsx','xlsx',${id},'incremental',${new Date(reference)},${status})`;
   for(const [index,[BB,AD]] of rows.entries()){
     const payload=JSON.stringify({data:{BB,AD},extra:{}});
     await db.$executeRaw`INSERT INTO ssa_content(digest,payload) VALUES(ssa_digest(${payload}::jsonb),${payload}::jsonb) ON CONFLICT DO NOTHING`;
     await db.$executeRaw`INSERT INTO logistics_document_observations(document_id,batch_id,reference_at,state_digest,source_digest,composite_key)
       VALUES(${ids[index]}::uuid,${id}::uuid,${new Date(reference)},ssa_digest(${payload}::jsonb),ssa_digest(${payload}::jsonb),${String(index)})`;
   }
 };
 expect(await read('2031-01-15')).toBeNull();
 await add('2031-01-15T02:59:00Z',[['A','Finalizado']]);
 await add('2031-01-15T03:01:00Z',[['A','Finalizado'],['B','Viagem finalizada'],['B','Finalizado']]);
 await add('2031-01-15T12:00:00Z',[['B','Finalizado'],['C','Finalizar viagem'],['','Finalizado']]);
 await add('2031-01-15T18:00:00Z',[['D','Finalizado']],'PREVIEW');
 await add('2031-01-16T03:00:00Z',[['B','Finalizado']]);
 expect(await read('2031-01-14')).toBe(1);
 expect(await read('2031-01-15')).toBe(1);
 expect(await read('2031-01-16')).toBe(0);
});
