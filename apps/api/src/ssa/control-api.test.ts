import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Os testes exigem PostgreSQL local.');
const schema='ssa_control_test_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db}=await import('../db');
const {operationalSearch}=await import('./search');
const {documents,trips,tripDetail}=await import('./queries');
const {outboundTransfers,outboundTransferDocuments}=await import('./outbound-transfers');
const {configureIntegration,integrationCredentials}=await import('./integrations');
const {readActiveSnapshot}=await import('../tracking');
const {can,AuthGuard,hashToken}=await import('../access');
const {Catalog}=await import('../catalog');
const {SsaOperationsController}=await import('./operations-controller');
const {notificationsCenter,readAllNotifications,archiveReadNotifications}=await import('../notifications-controller');
const {PortalController}=await import('../controller');
let actor:any,foreign:any,documentId:string;
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
 const other=await db.branch.create({data:{code:'FEC',name:'Feira',city:'Feira'}});
 actor=await db.user.create({data:{username:'control',email:'control@example.invalid',name:'Operação',role:'ADMIN',branchId:branch.id,passwordHash:'disabled',mustChangePassword:false,permissions:{}}});
 foreign={...actor,branchId:other.id};
 for(const b of [branch.id,other.id]){
  const data={E:'BUSCA-123',F:'01',G:'CT-e',AI:7,AG:10,BB:'VIAGEM-123',BC:'TST1A23',BD:'Motorista Controle',BG:'TST2B34',BF:'SSA',U:'SSA',N:'Cliente Controle',AJ:'NOTA-123',AD:'Em Transferência',AE:'SSA',W:'2026-01-01',X:'2099-01-01'};
  const [row]=await db.$queryRaw<{id:string}[]>`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${b}::uuid,'documento-controle',${JSON.stringify(data)}::jsonb,now()) RETURNING id`;
  if(b===branch.id)documentId=row.id;
 }
 await db.driver.create({data:{branchId:branch.id,name:'Motorista Controle'}});
 await db.driver.create({data:{branchId:other.id,name:'Motorista Isolado'}});
 await db.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,confirmed,driver,tractor,trailers) VALUES(${branch.id}::uuid,'FISICA-SEM-DOC','released',10,1,10,'','','')`;
},60000);
afterAll(async()=>{if(/^ssa_control_test_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();});

it('acompanha saídas pela linha e viagem atual, conserva os totais e isola a filial',async()=>{
 const base={C:'SSA',E:'00001',F:'01',G:'CT-e',AI:2,BB:'SAIDA-A',BC:'TST1A23',BD:'Motorista A',BG:'TST2B34',BH:'TST3C45',BF:'SSA -> FEC',U:'FEC',AD:'Em Transferência'};
 const fixtures=[
  {data:base},
  {data:{...base,E:'00002',AI:3,BF:null,BD:null}},
  {data:{...base,E:'00003',AI:4,BC:'TST4D56',BD:'Motorista B'}},
  {data:{...base,E:'00004',BB:'SAIDA-B',AI:7,BF:'SSA -> VDC -> ITN',U:'ITN',AD:'Distribuído'}},
  {data:{...base,E:'FOREIGN'},branch:foreign.branchId},
  {data:{...base,E:'INCOMING',BB:'ENTRADA',AW:'SAIDA-A',BF:'FEC -> SSA'}},
  {data:{...base,E:'NO-TRIP',BB:null}},
  {data:{...base,E:'SINGLE-UNIT',BB:'SEM-LINHA',BF:'SSA'}},
  {data:{...base,E:'PREFIX',BB:'OUTRA-ORIGEM',BF:'SSAX -> FEC'}},
  {data:{...base,E:'DELIVERED',Y:'2026-01-01'}},
  {data:{...base,E:'MISSING'},missing:true},
  {data:{...base,E:'HISTORICAL'},historical:true},
  {data:{...base,E:'INACTIVE'},active:false},
 ];
 try {
  for(const [index,row] of fixtures.entries())await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at,active,missing,historical_only)
   VALUES(${row.branch||actor.branchId}::uuid,${'outbound-check-'+index},${JSON.stringify(row.data)}::jsonb,now(),${row.active!==false},${!!row.missing},${!!row.historical})`;
  const result=await outboundTransfers(actor.branchId,{pageSize:1});
  expect(result).toMatchObject({total:2,documents:4,volumes:16,inTransit:1,inconsistent:1,pageSize:1});
  expect(result.items).toHaveLength(1);
  expect(result.items[0]).toMatchObject({trip:'SAIDA-A',documents:3,volumes:9,destinations:['FEC'],documentsWithoutRoute:1,inconsistent:true,drivers:['Motorista A','Motorista B'],trailers2:['TST3C45']});
  expect((await outboundTransfers(actor.branchId,{pageSize:1,page:2})).items[0]).toMatchObject({trip:'SAIDA-B',destinations:['ITN'],documents:1});
  expect(await outboundTransfers(actor.branchId,{q:'Motorista A'})).toMatchObject({total:2,documents:4});
  expect(await outboundTransfers(actor.branchId,{q:'Motorista B'})).toMatchObject({total:1,documents:3});
  expect(await outboundTransfers(actor.branchId,{destination:'FEC'})).toMatchObject({total:1,documents:3});
  expect(await outboundTransfers(actor.branchId,{status:'Distribuído'})).toMatchObject({total:1,documents:1});
  expect(await outboundTransfers(actor.branchId,{q:'inexistente'})).toMatchObject({items:[],total:0,documents:0});
  expect(await outboundTransfers(foreign.branchId)).toMatchObject({total:1,documents:1});
  const detail=await outboundTransferDocuments(actor.branchId,'SAIDA-A');
  expect(detail).toMatchObject({total:3});
  expect(detail.items.map((row:any)=>row.number)).toEqual(['00001','00002','00003']);
  expect(detail.items[0]).toMatchObject({series:'01'});
  expect(detail.items[0]).not.toHaveProperty('data');
  await expect(outboundTransferDocuments(foreign.branchId,'SAIDA-B')).rejects.toThrow('não encontrada');
  await expect(outboundTransferDocuments(actor.branchId,'ENTRADA')).rejects.toThrow('não encontrada');
  await expect(outboundTransfers(actor.branchId,{destination:'SSA OR true'})).rejects.toThrow('Destino inválido');
  const {TowerController}=await import('./controller');
  const controller=new TowerController();
  expect(()=>controller.outbound({actor:{...actor,branch:{code:'FEC'}}},{})).toThrow('Salvador');
  expect(()=>controller.outbound({actor:{...actor,branch:{code:'SSA'},permissions:{'operational:view':false}}},{})).toThrow('permissão');
 } finally {
  await db.$executeRaw`DELETE FROM logistics_documents WHERE composite_key LIKE 'outbound-check-%'`;
 }
});

it('busca documentos e viagens por nota fiscal/placa e isola filial e permissões',async()=>{
 expect((await operationalSearch(actor,'NOTA-123')).items).toEqual(expect.arrayContaining([expect.objectContaining({kind:'document',path:'/operacional/documentos/'+documentId})]));
 expect((await operationalSearch(actor,'TST1A23')).items).toEqual(expect.arrayContaining([expect.objectContaining({kind:'trip',title:'VIAGEM-123'})]));
 expect((await operationalSearch(actor,'Motorista Isolado')).items).toHaveLength(0);
 expect((await operationalSearch({...actor,permissions:{'drivers:view':false}},'Motorista Controle')).items.some(x=>x.kind==='driver')).toBe(false);
 await expect(operationalSearch({...actor,permissions:{'operational:view':false}},'NOTA-123')).rejects.toThrow();
 await expect(operationalSearch(actor,'a')).rejects.toThrow();
});
it('mantém operações físicas sem documentos e os totalizadores da população filtrada',async()=>{
 const result=await trips(actor.branchId,{filter:'released'});
 expect(result.total).toBe(1);expect(result.items[0]).toMatchObject({trip:'FISICA-SEM-DOC',physicalOnly:true,stage:'released'});
 expect(result.totals.docs).toBe(0);
 expect((await trips(actor.branchId,{filter:'empty'})).items[0].trip).toBe('FISICA-SEM-DOC');
 expect((await trips(foreign.branchId,{filter:'released'})).items).toHaveLength(0);
 await db.$executeRaw`UPDATE ssa_unloading SET status='finished' WHERE branch_id=${actor.branchId}::uuid AND trip='FISICA-SEM-DOC'`;
 expect((await trips(actor.branchId,{filter:'finished'})).total).toBe(1);
 expect((await trips(actor.branchId,{filter:'checking'})).total).toBe(0);
 await db.$executeRaw`UPDATE ssa_unloading SET status='checking' WHERE branch_id=${actor.branchId}::uuid AND trip='FISICA-SEM-DOC'`;
 expect((await trips(actor.branchId,{filter:'finished'})).total).toBe(0);
 expect((await trips(actor.branchId,{filter:'checking'})).total).toBe(1);
 const detail=await tripDetail(actor,'FISICA-SEM-DOC');
 expect(detail.sources.physical).toContain('Portal');expect(detail.documents.total).toBe(0);
 await expect(tripDetail(foreign,'FISICA-SEM-DOC')).rejects.toThrow();
});
it('recalcula documentos e buckets de viagens pela referência de prazo selecionada',async()=>{
 expect((await documents(actor.branchId,{filter:'overdue',deadlineMode:'original'})).total).toBe(1);
 expect((await documents(actor.branchId,{filter:'overdue',deadlineMode:'updated'})).total).toBe(0);
 const original=await trips(actor.branchId,{trip:'VIAGEM-123',deadlineMode:'original'});
 expect(original.items[0].buckets.overdue.docs).toBe(1);expect(original.totals.volumes).toBe(7);
 expect((await trips(actor.branchId,{trip:'VIAGEM-123',deadlineMode:'updated'})).items[0].buckets.other.docs).toBe(1);
});
it('configura credenciais criptografadas sem expor senha em status ou auditoria',async()=>{
 const secret='senha-sintetica-'+randomUUID();
 await expect(configureIntegration(actor,{enabled:true,minutes:10,mode:'browser'})).rejects.toThrow('APISUL_ENABLED=true');
 const result=await configureIntegration(actor,{enabled:false,minutes:10,username:'conta-teste',password:secret});
 expect(result.passwordSet).toBe(true);expect(JSON.stringify(result)).not.toContain(secret);
 expect((await integrationCredentials(actor.branchId))?.password).toBe(secret);
 const stored=await db.setting.findUnique({where:{key:'apisul:'+actor.branchId}});
 expect(JSON.stringify(stored)).not.toContain(secret);
 expect(JSON.stringify(await db.auditLog.findMany())).not.toContain(secret);
});
it('captura legada não presume que a previsão e a distância sejam para SSA',async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'patrus-snapshot-'));
 const filename=path.join(directory,'source.sqlite');
 const {DatabaseSync}=require('node:sqlite');const source=new DatabaseSync(filename);
 try{
  source.exec("CREATE TABLE apisul_batches(id TEXT,created TEXT,summary TEXT,state TEXT);CREATE TABLE config(key TEXT,value TEXT);CREATE TABLE datasets(id TEXT,source TEXT,active_batch TEXT);CREATE TABLE apisul_positions(batch TEXT,trip TEXT,destination_group TEXT,origin TEXT,horse TEXT,trailer TEXT,driver TEXT,location TEXT,progress REAL,distance_km REAL,started_at TEXT,eta TEXT,point TEXT)");
  source.prepare('INSERT INTO apisul_batches VALUES(?,?,?,?)').run('1','2026-11-25T12:00:00Z',JSON.stringify({origin:'apisul',valid:1}),'confirmed');
  source.exec("INSERT INTO config VALUES('active_apisul_ssa','1');INSERT INTO datasets VALUES('posicoes_ssa','apisul','1');INSERT INTO apisul_positions VALUES('1','VIAGEM-1','SSA','Origem','TST1A23','','','Teste',10,20,NULL,'2026-11-25T14:00:00Z','Parada intermediária')");
  expect(readActiveSnapshot(filename).rows[0]).toMatchObject({etaScope:'unknown',distanceScope:'unknown'});
 }finally{source.close();await rm(filename);await rmdir(directory);}
});
it('perfis especializados possuem consulta operacional e ações específicas, sem acesso padrão a paletes ou administração',async()=>{
 const {can:clientCan}=await import('../../../web/src/api');
 for(const role of ['DISTRIBUTION','SCHEDULER']){
  const user={...actor,role,branch:{code:'SSA'}};
  for(const [module,action,allowed] of [['operational','view',true],['operational','export',true],['operational','treat',true],['operational','arrive',false],['operational','unload',false],['operational','import',false],['operational','approve',false],['notifications','view',true],['drivers','view',true],['drivers','create',false],['vehicles','view',true],['pallets','view',false],['stock','view',false],['dashboard','view',false],['users','users',false],['settings','view',false]] as const){
   expect(can(user,module,action),role+':'+module+':'+action).toBe(allowed);
   expect(clientCan(user,module,action),role+':frontend:'+module+':'+action).toBe(allowed);
  }
  expect(can({...user,permissions:{'operational:treat':false}},'operational','treat')).toBe(false);
 }
 const controller=new SsaOperationsController();
 const routes=Object.values(Object.getOwnPropertyDescriptors(SsaOperationsController.prototype))
   .filter(d => typeof d.value === 'function').map(d => Reflect.getMetadata('path',d.value));
 expect(routes.filter(path => typeof path === 'string' && path.startsWith('appointment'))).toEqual([]);
 const request=(role:string)=>({actor:{...actor,role,branch:{code:'SSA'}}});
 await controller.treat(request('DISTRIBUTION'),{documents:[documentId],status:'analysis',note:'Conferir distribuição'});
 await controller.treat(request('SCHEDULER'),{documents:[documentId],status:'awaiting_appointment',note:'Conferir janela'});
});
it('cadastro dos novos perfis preserva senha temporária e bloqueio de primeiro acesso',async()=>{
 const catalog=new Catalog(),guard=new AuthGuard();
 for(const role of ['DISTRIBUTION','SCHEDULER']){
  const created=await catalog.user(actor,{name:'Perfil '+role,email:role.toLowerCase()+'.teste@patrus.com.br',branchId:actor.branchId,role});
  expect(created.user.role).toBe(role);expect(created.user.mustChangePassword).toBe(true);
  const token=randomUUID();
  await db.session.create({data:{id:hashToken(token),userId:created.user.id,csrf:'teste',expiresAt:new Date(Date.now()+60000)}});
  const request={path:'/api/ssa/dashboard',method:'GET',cookies:{patrus_session:token}};
  const context={switchToHttp:()=>({getRequest:()=>request})} as any;
  await expect(guard.canActivate(context)).rejects.toThrow('senha temporária');
  await db.user.update({where:{id:created.user.id},data:{mustChangePassword:false}});
  await expect(guard.canActivate(context)).resolves.toBe(true);
 }
});
it('central de notificações pagina e marca somente avisos do usuário e da filial da sessão',async()=>{
 // Previous workflows now create real operational event alerts. Isolate the
 // pagination fixture rather than assuming those workflows stay silent.
 await db.notification.deleteMany({where:{userId:actor.id,branchId:actor.branchId}});
 const colleague=await db.user.create({data:{username:'notificacao',email:'notificacao@example.invalid',name:'Outro colaborador',role:'OPERATOR',branchId:actor.branchId,passwordHash:'disabled',mustChangePassword:false}});
 await db.notification.createMany({data:[
  ...Array.from({length:24},(_,i)=>({branchId:actor.branchId,userId:actor.id,key:'ssa:overdue:'+i,title:'Prazo em atraso',message:'Registro de teste',link:'/operacional/documentos'})),
  {branchId:actor.branchId,userId:actor.id,key:'retired:due',title:'Aviso antigo',message:'Registro de teste',link:'/pending'},
  {branchId:actor.branchId,userId:actor.id,key:'ssa:tomorrow:1',title:'Prazo amanhã',message:'Registro de teste',link:'/operacional/documentos'},
  {branchId:actor.branchId,userId:colleague.id,key:'ssa:overdue:outro',title:'Outro usuário',message:'Privada',link:'/operacional/documentos'},
  {branchId:foreign.branchId,userId:actor.id,key:'ssa:overdue:filial',title:'Outra filial',message:'Privada',link:'/operacional/documentos'},
 ]});
 const first=await notificationsCenter(actor,{pageSize:20});
 expect(first.rows).toHaveLength(20);expect(first.total).toBe(25);expect(first.unread).toBe(25);
 const second=await notificationsCenter(actor,{pageSize:20,page:2});expect(second.rows).toHaveLength(5);
 const critical=await notificationsCenter(actor,{severity:'critical'});expect(critical.total).toBe(24);
 expect((await notificationsCenter(actor,{severity:'warning'})).total).toBe(1);
 const outside=await db.notification.findFirstOrThrow({where:{branchId:foreign.branchId,userId:actor.id}});
 expect((await new PortalController().notification({actor},outside.id,{read:true})).count).toBe(0);
 expect((await readAllNotifications(actor)).count).toBe(25);
 expect((await notificationsCenter(actor)).unread).toBe(0);
 expect((await archiveReadNotifications(actor)).count).toBe(25);
 expect((await notificationsCenter(actor)).total).toBe(0);
 expect((await notificationsCenter(actor,{status:'archived'})).total).toBe(25);
 expect((await db.notification.findUniqueOrThrow({where:{id:outside.id}})).read).toBe(false);
 expect((await notificationsCenter({...actor,id:colleague.id})).unread).toBe(1);
 await expect(notificationsCenter({...actor,permissions:{'notifications:view':false}})).rejects.toThrow('permissão');
 await expect(readAllNotifications({...actor,permissions:{'notifications:view':false}})).rejects.toThrow('permissão');
});
