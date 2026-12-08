import {beforeAll,afterAll,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import ExcelJS from 'exceljs';
vi.mock('../apisul-source', async (importOriginal) => ({
 ...(await importOriginal<typeof import('../apisul-source')>()),
 apisulSources: () => ({collector: 'fixture-collector', snapshot: undefined}),
}));
const schema='ssa_relation_test_'+randomUUID().replaceAll('-',''),url=new URL(process.env.DATABASE_URL!);url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db,transaction}=await import('../db');
const {publishPositions}=await import('../tracking');
const {trips,documents,tripDetail}=await import('./queries');
const {dashboard}=await import('./dashboard');
const {TowerController}=await import('./controller');
const {tracking}=await import('./tracking-service');
const {bahiaDay}=await import('./deadlines');
const {dateOffset}=await import('./tower-domain');
const {exportTower,towerExportData}=await import('./tower-export');
const {PersonalController,preferences}=await import('../account');
const day=bahiaDay();let actor:any,second:any;
beforeAll(async()=>{
 vi.stubEnv('APISUL_ENABLED','true');
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const b=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
 actor=await db.user.create({data:{username:'relation',email:'relation@example.invalid',name:'Relação',branchId:b.id,role:'ADMIN',passwordHash:'unused'}});
 second=await db.user.create({data:{username:'other',email:'other@example.invalid',name:'Outro',branchId:b.id,role:'VIEWER',passwordHash:'unused'}});
 let index=0;
 for(const [trip,status,offsets] of [['A','Em Transferência',[-5,0,1,2,15,null]],['B','Aguardando Descarregamento',[1,5]],['C','Finalizar viagem',[1]],['D','Finalizado',[3]],['E','Aguardando Agendamento',[null]],['F','Distribuído',[7]]] as [string,string,(number|null)[]][]){
  for(const offset of offsets){index++;const data={E:String(index),F:'1',G:index%2?'CT-e':'RPS',AI:index*3,AG:index,BB:trip,BC:'TST1A23',BG:'TST2B34',BH:trip==='A'?'TST3C45':null,BD:'Motorista de teste',BF:'FEC → SSA',C:'FEC',U:'SSA',AD:status,AE:trip==='A'&&index%2?'Novo Hamburgo - QHV':'VDC',W:offset===null?null:dateOffset(day,offset-1),X:offset===null?null:dateOffset(day,offset)};
   data.BF='FEC - SSA';await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${b.id}::uuid,${'doc-'+index},${JSON.stringify(data)}::jsonb,now())`;
  }
 }
 const distributed={E:'distributed-1',F:'1',G:'CT-e',AI:944,AG:99,BB:'G',BC:null,BG:'JQW7974',BH:null,BD:'',BF:'FEC - SSA',U:'SSA',AD:'Distribu\u00eddo',AE:'FEC',W:dateOffset(day,1),X:dateOffset(day,1)};
 await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,'doc-distributed',${JSON.stringify(distributed)}::jsonb,now())`;
 const cpqDistributed=[
  {E:'cpq-1',F:'1',G:'CT-e',AI:500,AG:100,AW:'other-trip-1',AX:'OLD1A23',AY:'Motorista antigo 1',BB:'H',BC:null,BG:'PZZ9386',BH:null,BD:null,BF:'CPQ - SSA',U:'SSA',AD:'Distribu\u00eddo',AE:'Campinas - CPQ/Hortolandia',W:dateOffset(day,1),X:dateOffset(day,1)},
  {E:'cpq-2',F:'1',G:'CT-e',AI:509,AG:101,AW:'other-trip-2',AX:'OLD2B34',AY:'Motorista antigo 2',BB:'H',BC:null,BG:'PZZ9386',BH:null,BD:null,BF:'CPQ - SSA',U:'SSA',AD:'Distribu\u00eddo',AE:'Campinas - CPQ/Hortolandia',W:dateOffset(day,1),X:dateOffset(day,1)},
 ];
 for(const [i,data] of cpqDistributed.entries())await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,${'doc-cpq-'+i},${JSON.stringify(data)}::jsonb,now())`;
},60000);
afterAll(async()=>{vi.unstubAllEnvs();if(/^ssa_relation_test_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();});
it('separa totais da página/consulta e vínculos/placas únicas',async()=>{
 const r=await trips(actor.branchId,{pageSize:2,sort:'trip',horizon:3,groupBy:'line'});
 expect(r.total).toBe(5);expect(r.pageTotals.trips).toBe(2);expect(r.totals.trips).toBe(5);
 expect(r.totals.tractor).toBe(5);expect(r.totals.uniqueTractors).toBe(1);expect(r.totals.trailer1).toBe(5);expect(r.totals.uniqueTrailers).toBe(2);
 expect(r.totals.docs).toBe(11);expect(r.totals.cte+r.totals.rps).toBe(r.totals.docs);
 expect(r.groupSummary['FEC - SSA'].totalGeneral).toBe(11);
 expect(r.statusSummary.reduce((n,s)=>n+s.count,0)).toBe(r.total);
 const waiting=r.items.find(x=>x.trip==='B');expect(waiting).toMatchObject({statusKey:'waiting',location:'Filial SSA \u2014 Salvador',locationSource:'BENNER',presenceAtUnit:true,distanceKm:0,arrivalLabel:'J\u00e1 chegou',trackingRequired:false});
 const next=await trips(actor.branchId,{pageSize:2,page:2,sort:'trip',horizon:3});expect(next.totals).toEqual(r.totals);expect(next.pageTotals.docs).not.toBe(r.pageTotals.docs);
});
it('reconcilia datas individuais + antes + após + sem prazo em todos os critérios',async()=>{
 for(const mode of ['docs','volumes','cte','rps','scheduled','critical']){
  const r=await trips(actor.branchId,{horizon:3,mode,sort:'trip'});
  for(const row of [...r.items,{matrix:r.totals.matrix}]){const {totalGeneral,...parts}=row.matrix;expect(Object.values(parts).reduce((n:any,v:any)=>n+v,0)).toBe(totalGeneral);}
 }
 const custom=await trips(actor.branchId,{trip:'A',deadlineFrom:dateOffset(day,-5),deadlineTo:dateOffset(day,1)});
 expect(custom.items[0].matrix[dateOffset(day,-5)]).toBe(1);expect(custom.items[0].matrix.after).toBe(2);expect(custom.items[0].matrix.none).toBe(1);expect(custom.items[0].totalGeneral).toBe(6);
});
it('includes FEC distributed cargo only when requested and keeps it outside the unit',async()=>{
 const standard=await trips(actor.branchId,{horizon:3});expect(standard.items.some(x=>x.trip==='G')).toBe(false);
 const expanded=await trips(actor.branchId,{horizon:3,includeDistributed:'true',distributedOrigin:'FEC'});
 const row=expanded.items.find(x=>x.trip==='G');expect(row).toMatchObject({statusKey:'distribution',location:'Filial FEC \u2014 Feira de Santana',locationSource:'BENNER',presenceAtUnit:false,arrivalLabel:'Aguardando in\u00edcio da transfer\u00eancia',docs:1,volumes:944});
});
it('includes distributed cargo from all origins by default and groups by current trip',async()=>{
 const expanded=await trips(actor.branchId,{horizon:3,includeDistributed:'true'});
 const distributed=expanded.items.filter(row=>row.statusKey==='distribution');
 expect(distributed.map(row=>row.trip).sort()).toEqual(['F','G','H']);
 expect(expanded.distributedOrigins.map((item:any)=>item.value)).toContain('Campinas - CPQ/Hortolandia');
 const cpq=await trips(actor.branchId,{horizon:3,includeDistributed:'true',distributedOrigin:'CPQ',statuses:'distribution'});
 expect(cpq.items).toHaveLength(1);
 expect(cpq.items[0]).toMatchObject({trip:'H',statusKey:'distribution',tractor:null,driver:null,trailer1:'PZZ9386',docs:2,volumes:1009,reconciliation:null});
 expect(cpq.totals.docs).toBe(2);expect(cpq.totals.volumes).toBe(1009);
});
it('inclui no dashboard apenas os distribuídos da FEC destinados a SSA',async()=>{
 const data=await new TowerController().dashboardTrips({actor:{...actor,branch:{code:'SSA'}}});
 expect(data.items.filter(row=>row.statusKey==='distribution').map(row=>row.trip)).toEqual(['G']);
 expect(data.items.some(row=>row.statusKey==='transfer')).toBe(true);
 expect(data.statusSummary.find(row=>row.key==='distribution')).toMatchObject({count:1,docs:1,volumes:944});
 const tripQuery=new URLSearchParams({includeDistributed:'true',distributedOrigin:'FEC',statuses:'distribution',trip:'G'});
 const detail=await documents(actor.branchId,{tripQuery:tripQuery.toString(),filter:'open',status:'Distribuído',dueDate:dateOffset(day,1)});
 expect(detail.total).toBe(1);
 expect(detail.items[0]).toMatchObject({number:'distributed-1',trip:'G',volumes:944});
});
it('filtra múltiplos status e aplica criticidade independentemente',async()=>{
 const r=await trips(actor.branchId,{statuses:'transfer,waiting'});expect(r.total).toBe(2);expect(r.items.map(x=>x.trip).sort()).toEqual(['A','B']);expect(r.counts.transfer+r.counts.waiting).toBe(r.total);
 const critical=await trips(actor.branchId,{statuses:'transfer,waiting',critical:'true'});expect(critical.items.every(x=>['P0','P1'].includes(x.priority))).toBe(true);
 const pending=await trips(actor.branchId,{finalizeOnly:'true'}),finalized=await trips(actor.branchId,{statuses:'finalized'});
 expect(pending.items.map(row=>[row.trip,row.statusKey,row.statusColor])).toEqual([['C','pendingFinalize','#B45309']]);
 expect(finalized.items.map(row=>[row.trip,row.statusKey,row.statusColor])).toEqual([['D','finalized','#475569']]);
 expect(finalized.facetCounts.pendingFinalize).toBe(1);
 await expect(trips(actor.branchId,{statuses:'inventado'})).rejects.toThrow();
});
it('separa viagens sem sincronização Apisul das transferências monitoradas',async()=>{
 const r=await trips(actor.branchId,{filter:'trackingUnavailable'});
 expect(r.total).toBe(1);expect(r.items[0].trip).toBe('A');expect(r.items[0].reconciliation).toBe('unavailable');
 expect(r.reconciliation).toMatchObject({transfer:1,unavailable:1,monitored:0,unconfirmed:0});
});
it('n\u00e3o confunde carga consolidada em filiais diferentes com conflito de ve\u00edculo',async()=>{
 const run=await db.trackingRun.create({data:{branchId:actor.branchId,source:'APISUL',sourceVersion:'fixture',capturedAt:new Date(),status:'SUCCESS',count:1}});
 await db.trackingPosition.create({data:{branchId:actor.branchId,trip:'A',origin:'FEC',destination:'SSA',tractor:'TST1A23',trailer:'TST2B34',driver:'Motorista de teste',location:'Posicao de teste',progress:50,distanceKm:100,observedAt:new Date(),status:'Em transito',runId:run.id}});
 const r=await trips(actor.branchId,{trip:'A',filter:'transfer'});expect(r.items[0]).toMatchObject({inconsistent:true,vehicleInconsistent:false,reconciliation:'monitored'});
 await db.trackingPosition.deleteMany({where:{branchId:actor.branchId,trip:'A'}});await db.trackingRun.delete({where:{id:run.id}});
});
it('mantém a última posição se o Apisul cair e só limpa o aviso após nova captura válida',async()=>{
 const branchId=actor.branchId;
 const recent=new Date(Date.now()-60000);
 const success=await db.trackingRun.create({data:{branchId,source:'APISUL',sourceVersion:'fixture',createdAt:recent,capturedAt:recent,status:'SUCCESS',count:1}});
 const position=await db.trackingPosition.create({data:{branchId,trip:'A',origin:'FEC',destination:'SSA',tractor:'TST1A23',trailer:'TST2B34',driver:'Motorista de teste',location:'Última posição válida',progress:50,distanceKm:100,observedAt:recent,status:'Em trânsito',runId:success.id}});
 const failed=await db.trackingRun.create({data:{branchId,source:'APISUL',sourceVersion:'',createdAt:new Date(Date.now()-30000),status:'FAILED',count:0}});
 const retry=await db.trackingRun.create({data:{branchId,source:'APISUL',sourceVersion:'',status:'RUNNING',count:0}});
 try {
  const fleet=await trips(branchId,{statuses:'transfer,waiting'});
  expect(fleet.reconciliation).toMatchObject({snapshotStale:true,apisul:{state:'failed',label:'Apisul indisponível'}});
  expect(fleet.items.find(x=>x.trip==='A')).toMatchObject({location:'Última posição válida',gpsStale:true,reconciliation:'stale'});
  expect(fleet.items.find(x=>x.trip==='B')).toMatchObject({statusKey:'waiting',presenceAtUnit:true});
  expect((await tracking(actor)).rows[0]).toMatchObject({location:'Última posição válida',gpsStale:true});
  expect((await dashboard(branchId)).integrations.apisul.state).toBe('failed');
  await db.trackingRun.update({where:{id:retry.id},data:{status:'SUCCESS',capturedAt:new Date(),count:1}});
  await db.trackingPosition.update({where:{id:position.id},data:{runId:retry.id}});
  expect((await trips(branchId,{})).reconciliation).toMatchObject({snapshotStale:false,apisul:{state:'healthy'}});
 } finally {
  await db.trackingPosition.delete({where:{id:position.id}});
  await db.trackingRun.deleteMany({where:{id:{in:[success.id,failed.id,retry.id]}}});
 }
});
it('agrupa status e ordena apenas transferências pela distância final, com valores desconhecidos no fim',async()=>{
 const branchId=actor.branchId;
 const now=new Date();
 const transfers=['NEAR','NEXTSTOP','UNKNOWN'];
 try {
  for(const trip of transfers) {
   const data={E:trip,F:'1',G:'CT-e',AI:1,BB:trip,BC:'TST1A23',BG:'TST2B34',BF:'FEC - SSA',U:'SSA',AD:'Em Transferência'};
   await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${branchId}::uuid,${'km-test-'+trip},${JSON.stringify(data)}::jsonb,now())`;
  }
  const common={origin:'FEC',destination:'SALVADOR - SSA',tractor:'TST1A23',trailer:'TST2B34',observedAt:now,nextStop:'FEIRA DE SANTANA - FEC'};
  const run=await transaction(tx=>publishPositions(tx,branchId,'APISUL','km-fixture',now,[
   {...common,trip:'A',distanceKm:488,distanceScope:'unknown'},
   {...common,trip:'NEAR',distanceKm:94,distanceScope:'destination'},
   {...common,trip:'NEXTSTOP',distanceKm:5,distanceScope:'next_stop'},
  ]));
  await db.trackingRun.update({where:{id:run.id},data:{message:'6 viagens na Bahia em 1 página(s). 3 com destino SSA.'}});
  const query={groupBy:'status',statuses:'transfer,waiting',sort:'trip',pageSize:3};
  expect((await trips(branchId,query)).items.map(x=>x.trip)).toEqual(['B','NEAR','A']);
  expect((await trips(branchId,{...query,page:2})).items.map(x=>x.trip)).toEqual(['NEXTSTOP','UNKNOWN']);
  const panel=await dashboard(branchId);
  expect(panel.fleet.tableItems.filter(x=>x.statusKey==='transfer').slice(0,2).map(x=>[x.trip,x.distanceKm,x.distanceScope])).toEqual([
   ['NEAR',94,'destination'],['A',488,'destination'],
  ]);
  expect(panel.fleet.tableItems.find(x=>x.trip==='NEXTSTOP')).toMatchObject({distanceKm:5,distanceScope:'next_stop'});
 } finally {
  await db.trackingPosition.deleteMany({where:{branchId}});
  await db.$executeRaw`DELETE FROM ssa_tracking_current_detail WHERE branch_id=${branchId}::uuid`;
  await db.$executeRaw`DELETE FROM ssa_tracking_events WHERE branch_id=${branchId}::uuid`;
  await db.trackingRun.deleteMany({where:{branchId,sourceVersion:'km-fixture'}});
  await db.$executeRaw`DELETE FROM logistics_documents WHERE branch_id=${branchId}::uuid AND composite_key LIKE 'km-test-%'`;
 }
});
it('detalha a data selecionada mantendo a população filtrada da torre',async()=>{
 const query=new URLSearchParams({statuses:'transfer,waiting',horizon:'3'}).toString();
 const list=await documents(actor.branchId,{tripQuery:query,dueDate:dateOffset(day,1),filter:'open'});expect(list.total).toBe(2);expect(new Set(list.items.map(x=>x.trip))).toEqual(new Set(['A','B']));
 const volumes=await trips(actor.branchId,{trip:'A',horizon:3,mode:'volumes'});const cell=await documents(actor.branchId,{tripQuery:'horizon=3&trip=A',trip:'A',dueDate:dateOffset(day,1),filter:'open'});expect(cell.items.reduce((n,x)=>n+x.volumes,0)).toBe(volumes.items[0].matrix[dateOffset(day,1)]);
 expect((await tripDetail(actor,'A',{filter:'near'})).trip.trip).toBe('A');
});
it('exporta toda a consulta com colunas na ordem selecionada, cores e resumo',async()=>{
 const query={page:2,pageSize:1,sort:'trip',horizon:3,statuses:'transfer,waiting',format:'xlsx',columns:JSON.stringify(['trip','status','rps',dateOffset(day,1),'totalGeneral'])};
 const data=await towerExportData(actor.branchId,query);expect(data.rows).toHaveLength(2);expect(data.columns.map(c=>c.key)).toEqual(JSON.parse(query.columns));
 const stream:any=new PassThrough(),chunks:Buffer[]=[];stream.type=()=>stream;stream.attachment=()=>stream;stream.on('data',(c:Buffer)=>chunks.push(c));
 await exportTower(actor.branchId,query,stream);const book=new ExcelJS.Workbook();await book.xlsx.load(Buffer.concat(chunks) as any);const sheet=book.getWorksheet('Relação Operacional')!;
 expect(sheet.rowCount).toBe(5);expect(sheet.getRow(2).getCell(5).value).toBe('Total Geral');expect(sheet.getRow(5).getCell(5).value).toBe(8);expect(book.getWorksheet('Resumo operacional')).toBeTruthy();expect((sheet.getRow(3).getCell(4).fill as any).fgColor.argb).toBe('FFFFE2E5');
});
it('persiste visualizações somente para o usuário e valida a configuração',async()=>{
 const controller=new PersonalController(),settings={...preferences({}).tower,query:'statuses=waiting',indicators:['waiting'],defaultStatuses:['waiting'],density:'comfortable'};
 const value=await controller.setPreferences({actor},{tower:{...preferences({}).tower,views:[{id:'my-view',name:'Minha operação',settings}],defaultView:'my-view'}});
 expect(value.tower.views[0].settings.query).toBe('statuses=waiting');
 expect(preferences((await db.user.findUniqueOrThrow({where:{id:actor.id}})).preferences).tower.defaultView).toBe('my-view');
 expect(preferences((await db.user.findUniqueOrThrow({where:{id:second.id}})).preferences).tower.views).toHaveLength(0);
 await expect(controller.setPreferences({actor},{tower:{views:[{id:'a',name:'A',settings:{pageSize:999}}]}})).rejects.toThrow();
});

it('reconcilia os sinais por documento e separa os vínculos de cada viagem no mesmo agendamento',async()=>{
 const {saveAppointment}=await import('./care');
 const docs=await documents(actor.branchId,{trip:'A'});
 const other=await documents(actor.branchId,{trip:'B'});
 const selected=docs.items.slice(0,2);
 const ids=selected.map(row=>row.id);
 const windowStart=new Date(Date.now()+86400000).toISOString();
 const {id}=await saveAppointment(actor,{status:'confirmed',windowStart,windowEnd:windowStart,documents:[...ids,other.items[0].id]});
 await saveAppointment(actor,{status:'pending',documents:[docs.items[2].id]});
 await db.$executeRaw`UPDATE logistics_documents SET data=jsonb_set(data,'{AL}','"Conferência registrada"') WHERE id=${ids[0]}::uuid`;
 const scope={tripQuery:'trip=A',filter:'open'};
 const row=(await trips(actor.branchId,{trip:'A'})).items[0];
 expect(row.appointments).toBe(2);
 const confirmed=await documents(actor.branchId,{...scope,measureFilter:'scheduled'});
 expect(confirmed.items.map(x=>x.id).sort()).toEqual(ids.sort());
 const occurrences=await documents(actor.branchId,{...scope,documentFilter:'occurrence'});
 expect(occurrences.total).toBe(row.occurrenceDocs);
 expect(occurrences.items.map(x=>x.id)).toContain(selected[0].id);
 expect((await documents(actor.branchId,{...scope,measureFilter:'critical'})).total).toBe(row.criticalDocs);
 const trip=await tripDetail(actor,'A');
 expect(trip.appointments.find(a=>a.id===id)?.documents).toEqual(selected.map(d=>[d.type,d.number,d.series].join(' ')).sort((a,b)=>a.split(' ')[1].localeCompare(b.split(' ')[1])));
});
