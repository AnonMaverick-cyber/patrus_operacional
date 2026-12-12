import {beforeAll,afterAll,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {PassThrough} from 'node:stream';
import path from 'node:path';
import ExcelJS from 'exceljs';

const url=new URL(process.env.DATABASE_URL!);
if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Teste exige PostgreSQL local.');
const schema='ssa_review_'+randomUUID().replaceAll('-','');
url.searchParams.set('schema',schema);process.env.DATABASE_URL=url.toString();
const {db,transaction}=await import('../db');
const {documents,trips,tripDetail}=await import('./queries');
const {publishPositions}=await import('../tracking');
const {exportTower}=await import('./tower-export');
const {bahiaDay}=await import('./deadlines');
const {dateOffset}=await import('./tower-domain');
let actor:any;
const day=bahiaDay();
async function addDocument(trip:string,index:number,extra:Record<string,unknown>={}){
 const data={E:String(index),F:'01',G:'CT-e',AI:3,AG:1,BB:trip,BC:'TST1A23',BG:'TST2B34',BD:'Equipe',BF:'FEC - SSA',C:'FEC',U:'SSA',AD:'Em Transferência',AE:'SSA',W:dateOffset(day,1),X:dateOffset(day,1),...extra};
 await db.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,data,reference_at) VALUES(${actor.branchId}::uuid,${trip+'-'+index},${JSON.stringify(data)}::jsonb,now())`;
}
beforeAll(async()=>{
 execFileSync(process.execPath,[path.resolve('../../node_modules/prisma/build/index.js'),'migrate','deploy'],{cwd:process.cwd(),env:process.env,stdio:'pipe'});
 const branch=await db.branch.create({data:{code:'SSA',name:'Salvador',city:'Salvador'}});
 actor=await db.user.create({data:{username:'review',email:'review@example.invalid',name:'Operação de teste',role:'ADMIN',branchId:branch.id,passwordHash:'disabled',mustChangePassword:false,permissions:{}}});
 for(let i=1;i<=45;i++)await addDocument('HISTORICAL',i,{Y:day,AL:i>40?'Ocorrência preservada':null});
 for(const trip of ['NULL-A','NULL-B','ETA-A','ETA-B','STALE'])await addDocument(trip,1);
 await db.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,confirmed,driver,tractor,trailers) VALUES(${actor.branchId}::uuid,'PHYSICAL','released',10,1,10,'Equipe','TST3C45','TST4D56 / TST5E67')`;
 const observed=new Date();
 await transaction(tx=>publishPositions(tx,actor.branchId,'MANUAL','regression',observed,[
  ...['ETA-A','ETA-B'].map((trip,i)=>({trip,destination:'SSA',tractor:'TST1A23',trailer:'TST2B34',driver:'Equipe',observedAt:observed,eta:new Date(Date.now()+(i+2)*86400000).toISOString(),etaScope:'destination',distanceScope:'destination',distanceKm:100})),
  {trip:'STALE',destination:'SSA',tractor:'TST1A23',trailer:'TST2B34',driver:'Equipe',observedAt:new Date(Date.now()-86400000),eta:new Date(Date.now()+3*86400000).toISOString(),etaScope:'destination',distanceScope:'destination',distanceKm:100},
 ]));
},60000);
afterAll(async()=>{if(/^ssa_review_[a-f0-9]{32}$/.test(schema))await db.$executeRawUnsafe('DROP SCHEMA "'+schema+'" CASCADE');await db.$disconnect();});

it('abre viagem histórica entregue e pagina somente documentos com ocorrência',async()=>{
 const historical=await tripDetail(actor,'HISTORICAL');
 expect(historical.trip).toMatchObject({trip:'HISTORICAL',historicalOnly:true,docs:45,volumes:135});
 expect(historical.session).toBeNull();
 const first=await tripDetail(actor,'HISTORICAL',{documentFilter:'occurrence',pageSize:2});
 expect(first.documents.total).toBe(5);expect(first.documents.items).toHaveLength(2);
 expect(first.documents.items.every((r:any)=>r.occurrence==='Ocorrência preservada')).toBe(true);
 const last=await tripDetail(actor,'HISTORICAL',{documentFilter:'occurrence',pageSize:2,page:3});
 expect(last.documents.total).toBe(5);expect(last.documents.items).toHaveLength(1);
 const all=await documents(actor.branchId,{documentFilter:'occurrence'});
 expect(all.total).toBe(5);
 await expect(documents(actor.branchId,{documentFilter:'invalid'})).rejects.toThrow();
});
it('aplica filtros de veículos e não presume origem/destino de operações sem documento',async()=>{
 expect((await trips(actor.branchId,{filter:'released',trailer:'TST5E67'})).items.map(r=>r.trip)).toEqual(['PHYSICAL']);
 expect((await trips(actor.branchId,{filter:'released',vehicle:'TST3C45'})).total).toBe(1);
 for(const query of [{trailer:'INEXISTENTE'},{vehicle:'INEXISTENTE'},{origin:'FEC'},{destination:'SSA'}])expect((await trips(actor.branchId,{filter:'released',...query})).total).toBe(0);
});
it('consulta agendamentos em aberto da viagem e filtra as placas antes de paginar',async()=>{
 const trip='2026/AGENDA-1';
 await addDocument(trip,101,{AL:'Aguardando Agendamento',AJ:'90031',N:'Destinatário teste'});
 await addDocument(trip,102,{AL:'Entrega Programada - 12/12 às 9h',BH:'TST3C45',G:'RPS'});
 await addDocument(trip,103,{AL:'Conferência registrada',BH:'TST3C45'});
 await addDocument(trip,104,{AL:'Entrega Programada',BH:'TST3C45',Y:day});
 await addDocument('2026/AGENDA-2',105,{AL:'Aguardando Agendamento',BH:'TST3C45'});
 const query={documentFilter:'appointment',documentSort:'number',pageSize:1};
 const first=await tripDetail(actor,trip,query);
 expect(first.documents.total).toBe(2);
 expect(first.documents.items).toMatchObject([{number:'101',appointmentNote:'Aguardando Agendamento',
  invoice:'90031',customer:'Destinatário teste',trailer1:'TST2B34',trailer2:null}]);
 const second=await tripDetail(actor,trip,{...query,page:2});
 expect(second.documents.items).toMatchObject([{number:'102',type:'RPS',trailer1:'TST2B34',
  trailer2:'TST3C45',appointmentNote:'Entrega Programada - 12/12 às 9h'}]);
 const trailer=await tripDetail(actor,trip,{...query,trailer:'TST3C45'});
 expect(trailer.documents.total).toBe(1);
 expect(trailer.documents.items.map(row=>row.number)).toEqual(['102']);
 const invoice=await tripDetail(actor,trip,{...query,q:'90031'});
 expect(invoice.documents.items.map(row=>row.number)).toEqual(['101']);
});
it('mantém nulos ao final nas duas direções e não cria P0 a partir de ETA desatualizada',async()=>{
 const asc=await trips(actor.branchId,{sort:'eta'}),desc=await trips(actor.branchId,{sort:'-eta'});
 expect(asc.items.slice(0,3).every(r=>r.eta!=null)).toBe(true);
 expect(desc.items.slice(0,3).every(r=>r.eta!=null)).toBe(true);
 expect(asc.items.filter(r=>r.eta==null).map(r=>r.trip)).toEqual(desc.items.filter(r=>r.eta==null).map(r=>r.trip));
 const stale=asc.items.find(r=>r.trip==='STALE');expect(stale).toMatchObject({gpsStale:true,risk:null,priority:'P1'});expect(stale.riskReason).toContain('sem atualização');
 expect(asc.items.find(r=>r.trip==='ETA-A')).toMatchObject({gpsStale:false,risk:true,priority:'P0'});
});
async function exported(format:string,columns:string[]){
 const stream:any=new PassThrough(),chunks:Buffer[]=[];stream.type=()=>stream;stream.attachment=()=>stream;stream.on('data',(chunk:Buffer)=>chunks.push(chunk));
 await exportTower(actor.branchId,{format,trip:'NULL-A',columns},stream);return Buffer.concat(chunks);
}
it('preserva total numérico na primeira coluna exportada em XLSX e CSV',async()=>{
 for(const columns of [['volumes','trip','docs'],['volumes','docs']]){
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await exported('xlsx',columns) as any);
  const sheet=workbook.getWorksheet('Relação Operacional')!,total=sheet.getRow(sheet.rowCount);
  expect(total.getCell(1).value).toBe(3);expect(total.getCell(columns.indexOf('docs')+1).value).toBe(1);
  const last=(await exported('csv',columns)).toString('utf8').trim().split('\r\n').at(-1)!;
  expect(last.startsWith('"3";')).toBe(true);expect(last.endsWith('"1"')).toBe(true);
 }
});
