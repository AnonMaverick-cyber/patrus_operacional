import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { copyFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { bennerDirectory, baseWorkbook as reference } from '../../../../scripts/benner-references';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as XLS from '@e965/xlsx';
import { headers, readLogistics,validFiscalKey } from './import-reader';

const root = path.resolve('../..');
const url = new URL(process.env.DATABASE_URL!);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  throw new Error('Testes de importação exigem PostgreSQL local.');
const schema = 'ssa_import_test_' + randomUUID().replaceAll('-', '');
url.searchParams.set('schema', schema);
process.env.DATABASE_URL = url.toString();
process.env.STORAGE_PATH = path.join(process.env.PATRUS_TEST_ROOT!, schema);
const { db } = await import('../db');
const { uploadDirectory, enqueue, processImport, batchDetail, publishImport, restoreImport, purgeImportFiles } =
  await import('./import-service');
const dailySnapshots = [['RESUMO.24.11..xlsx','2026-11-24T07:00:00-03:00',12131,68435],['base 25.11.xlsx','2026-11-25T07:00:00-03:00',11648,65113]] as const;
let actor: any;
beforeAll(async () => {
  execFileSync(
    process.execPath,
    [path.join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy'],
    { env: process.env, cwd: path.join(root, 'apps/api'), stdio: 'pipe' },
  );
  const branch = await db.branch.create({ data: { code: 'SSA', city: 'Salvador', name: 'SSA' } });
  actor = await db.user.create({
    data: {
      name: 'Importação de teste',
      username: 'ssa-test',
      mustChangePassword: false,
      email: 'ssa-test@example.invalid',
      branchId: branch.id,
      passwordHash: 'unused',
      role: 'ADMIN',
    },
  });
  await mkdir(uploadDirectory, { recursive: true });
}, 60000);
afterAll(async () => {
  if (/^ssa_import_test_[0-9a-f]{32}$/.test(schema))
    await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
  await db.$disconnect();
  const tempRoot = path.join(process.env.PATRUS_TEST_ROOT!, schema);
  if (path.resolve(uploadDirectory) === path.join(tempRoot, 'ssa-imports'))
    await rm(tempRoot, { recursive: true, force: true });
},60000);
const columns = (number: string, status: string, extra: Record<number, any> = {}) => {
  const cells = Array(65).fill('');
  Object.assign(
    cells,
    {
      2: 'Salvador - SSA',
      4: number,
      5: '01',
      6: 'RPS',
      9: '001',
      12: '002',
      14: '003',
      16: '004',
      20: 'Salvador - SSA',
      29: status,
      30: 'Feira de Santana - FEC',
      34: 7,
      50: 'Origem',
      55: 'Transferência',
    },
    extra,
  );
  return cells;
};
async function create(rows:any[][],reference:string,mode='incremental',coverage?:{coverageFrom:string;coverageTo:string}) {
  const file = path.join(uploadDirectory, 'csv-' + randomUUID());
  await writeFile(
    file,
    [headers, ...rows]
      .map((r) => r.map((x) => '"' + String(x ?? '').replaceAll('"', '""') + '"').join(';'))
      .join('\r\n'),
  );
  const batch = await enqueue(
    actor,
    { path: file, originalname: 'atualizacao.csv' } as any,
    new Date(reference),
    mode,
    undefined,
    false,
    mode==='full',
    coverage,
  );
  await processImport(batch.id);
  return batchDetail(actor.branchId, batch.id);
}
const lookup = async (n: string) =>
  (
    await db.$queryRaw<
      any[]
    >`SELECT data,active,missing FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND data->>'E'=${n}`
  )[0];
describe('Importação de documentos SSA', () => {
  it('bloqueia cabeçalho alterado e total divergente, mas preserva status ausente',async()=>{
    const swapped=[...headers];
    [swapped[29],swapped[30]]=[swapped[30],swapped[29]];
    const changed=await create([columns('HEADER-1','Pendente'),swapped,columns('HEADER-2','Em transferência')],'2022-12-01');
    expect(changed.status).toBe('FAILED');
    expect(changed.errors[0].reason).toContain('linha 3');
    const blank=await create([columns('STATUS-1','Em transferência'),columns('STATUS-2','   ')],'2022-12-02');
    expect(blank.stats).toMatchObject({invalid:0,valid:2});
    expect((await publishImport(actor,blank.id)).status).toBe('PUBLISHED');
    expect((await lookup('STATUS-2')).data.AD).toBeNull();
    const total=Array(65).fill('');
    total[0]=2;
    total[34]=20;
    const incomplete=await create([columns('TOTAL-1','Pendente'),columns('TOTAL-2','Pendente'),total],'2022-12-03');
    expect(incomplete.status).toBe('FAILED');
    expect(incomplete.errors[0].reason).toContain('Total de volumes divergente');
    expect(await lookup('TOTAL-1')).toBeUndefined();
  });
  it('preserva a prévia quando o perfil responsável perde permissão antes da publicação', async () => {
    const restricted = await db.user.create({data:{
      branchId:actor.branchId,username:'send-revoked',email:'send-revoked@example.invalid',name:'Teste revogação',
      role:'ADMIN',passwordHash:'unused',mustChangePassword:false,
    }});
    const file = path.join(uploadDirectory,'revoked-'+randomUUID());
    const input = [headers,columns('REVOCADO','Em Transferência')].map(row=>row.join(';')).join('\r\n');
    await writeFile(file,input);
    const batch = await enqueue(restricted,{path:file,originalname:'revogado.csv'},new Date('2023-01-01'),
      'incremental',undefined,true);
    await db.user.update({where:{id:restricted.id},data:{permissions:{'operational:import':false}}});
    await processImport(batch.id);
    expect(await batchDetail(actor.branchId,batch.id)).toMatchObject({
      status:'PREVIEW',auto_publish:false,stats:{publishError:expect.stringContaining('permissão')},
    });
    expect(await lookup('REVOCADO')).toBeUndefined();
  });
  it('preserva identidades e histórico, reconcilia ausentes e restaura o último lote', async () => {
    const items = [columns('0001', 'Em Transferência'), columns('0002', 'Em Transferência')];
    const base = await create(items, '2024-01-01');
    expect(base.stats).toMatchObject({ valid: 2, volumes: 14, invalid: 0 });
    expect((await publishImport(actor, base.id)).status).toBe('PUBLISHED');
    expect((await create(items, '2024-01-01')).id).toBe(base.id);
    const current = await create(
      [columns('0001', 'Em Descarregamento'), columns('0001', 'Em Descarregamento')],
      '2024-01-03',
      'full',
    );
    expect(current.stats).toMatchObject({ valid: 1, duplicates: 1 });
    await publishImport(actor, current.id);
    expect(await lookup('0002')).toMatchObject({ active: true, missing: true });
    const futureHistorical = await create([columns('0001', 'Pendente')], '2024-01-04', 'historical');
    await expect(publishImport(actor, futureHistorical.id)).rejects.toThrow('Referência histórica posterior');
    const historical = await create(
      [columns('0001', 'Pendente'), columns('0003', 'Pendente')],
      '2024-01-02',
      'historical',
    );
    await publishImport(actor, historical.id);
    expect((await lookup('0001')).data).toMatchObject({
      AD: 'Em Descarregamento',
      J: '001',
      M: '002',
      O: '003',
      Q: '004',
      AY: 'Origem',
      BD: 'Transferência',
    });
    expect(await lookup('0003')).toMatchObject({ active: true, missing: true });
    await restoreImport(actor, historical.id, 'Corrigir a referência histórica');
    expect((await lookup('0003')).active).toBe(false);
    await restoreImport(actor, current.id, 'Teste de recuperação');
    expect(await lookup('0002')).toMatchObject({ active: true, missing: false });
    expect((await lookup('0001')).data.AD).toBe('Em Transferência');
  });
  it('mantém o total em transferência e confirma os volumes quando o documento avança após a descarga',async()=>{
    const trip='VOLUME-INICIAL';
    const cargo=(id:string,status:string,qty:number,viagem=trip)=>columns(id,status,{20:'SSA',30:'SSA',34:qty,53:viagem,57:'FEC - SSA'});
    const publish=async(rows:any[][],day:number)=>{
      const batch=await create(rows,'2024-01-0'+day+'T10:00:00Z');
      expect((await publishImport(actor,batch.id)).status).toBe('PUBLISHED');
    };
    const progress=()=>db.$queryRaw`SELECT initial::int,conciliated::int FROM ssa_unload_progress_current
      WHERE branch_id=${actor.branchId}::uuid AND trip=${trip}`;
    await publish([cargo('DESC-A','Em Transferência',10),cargo('DESC-B','Em Transferência',20)],1);
    expect(await progress()).toEqual([{initial:30,conciliated:0}]);
    const fora=cargo('DESC-A','Aguardando Distribuição',10);
    fora[30]='Feira de Santana - FEC';
    await publish([fora,cargo('DESC-B','Aguardando Descarregamento',20)],2);
    expect(await progress()).toEqual([{initial:30,conciliated:0}]);
    await publish([cargo('DESC-A','Em Descarregamento',10),cargo('DESC-B','Aguardando Distribuição',20,'VIAGEM-DISTRIBUICAO')],3);
    expect(await progress()).toEqual([{initial:30,conciliated:20}]);
    const {pendingUnloadDocuments}=await import('./unload-reconciliation');
    expect(await pendingUnloadDocuments(actor.branchId,trip)).toEqual([
      expect.objectContaining({document:'DESC-A',volumes:10,currentBranch:'SSA',status:'Em Descarregamento'}),
    ]);
    expect(await pendingUnloadDocuments(randomUUID(),trip)).toEqual([]);

    await publish([cargo('DESC-A','Aguardando Conferência',10),cargo('DESC-B','Em Transferência',20,'OUTRA-VIAGEM')],4);
    expect(await progress()).toEqual([{initial:30,conciliated:30}]);
  });
  it('reutiliza conteúdo idêntico, respeita a cobertura e mantém a base inicial da descarga',async()=>{
    const cargo=(n:string,status:string,emission:string,trip='HIST-YARD')=>columns(n,status,{
      21:emission,30:'Salvador - SSA',53:trip,54:'TST1A23',56:'',57:'FEC - SSA',58:'TST2B34',
    });
    const rows=[
      cargo('COVER-1','Aguardando Descarregamento','2024-01-03'),
      cargo('COVER-2','Aguardando Descarregamento','2024-01-03'),
      cargo('OUTSIDE-COVERAGE','Aguardando Descarregamento','2023-12-25','OUTSIDE-YARD'),
    ];
    const first=await create(rows,'2024-01-04T12:00:00Z');
    await publishImport(actor,first.id);
    const repeat=await create(rows,'2024-01-05T12:00:00Z');
    expect(repeat.id).toBe(first.id);
    const reordered=await create([...rows].reverse(),'2024-01-06T12:00:00Z');
    await publishImport(actor,reordered.id);
    const ids=[first.id,reordered.id];
    expect(await db.$queryRaw`SELECT count(*)::int n,count(DISTINCT state_digest)::int states
      FROM logistics_document_observations WHERE batch_id=ANY(${ids}::uuid[])`).toEqual([{n:6,states:3}]);
    const scoped=await create([cargo('COVER-1','Aguardando Conferência','2024-01-03')],'2024-01-07T12:00:00Z','full',{
      coverageFrom:'2024-01-01',coverageTo:'2024-01-07',
    });
    expect((await publishImport(actor,scoped.id)).status).toBe('PUBLISHED');
    expect(await lookup('OUTSIDE-COVERAGE')).toMatchObject({missing:false});
    expect(await lookup('COVER-2')).toMatchObject({missing:true});
    expect(await db.$queryRaw`SELECT initial::int,conciliated::int,unknown::int FROM ssa_unload_progress_current
      WHERE branch_id=${actor.branchId}::uuid AND trip='HIST-YARD'`).toEqual([{initial:14,conciliated:7,unknown:7}]);
    const {observedHistory,documentChanges}=await import('./history');
    const historic=await observedHistory(actor,{from:'2024-01-04',to:'2024-01-07',q:'COVER-1'});
    expect(historic.items).toHaveLength(3);
    expect(await documentChanges(actor,historic.items[0].id)).toEqual([expect.objectContaining({
      label:'Status',previous:'Aguardando Descarregamento',value:'Aguardando Conferência',batch_id:scoped.id,
    })]);
    const {operationalSearch}=await import('./search');
    const [byPlate,byDocument]=await Promise.all([operationalSearch(actor,'tst-1a23'),operationalSearch(actor,'COVER-1')]);
    expect(byPlate.items).toContainEqual(expect.objectContaining({kind:'trip',title:'HIST-YARD'}));
    expect(byDocument.items).toContainEqual(expect.objectContaining({kind:'document',title:'RPS COVER-1'}));
    await restoreImport(actor,scoped.id,'Teste de recuperação da cobertura');
    expect(await lookup('COVER-2')).toMatchObject({missing:false});
  });
  it('retém conflitos e linhas inválidas antes da publicação', async () => {
    const batch = await create(
      [
        columns('0004', 'Pendente'),
        columns('0004', 'Concluído'),
        columns('0005', 'Pendente', { 34: -1 }),
      ],
      '2024-02-01',
    );
    expect(batch.stats).toMatchObject({ invalid: 1, conflicts: 2 });
    expect((await publishImport(actor, batch.id)).status).toBe('PREVIEW');
    expect(await lookup('0004')).toBeUndefined();
  });
  it('impede que dois status com a mesma referência sejam decididos pela ordem de envio',async()=>{
    const at='2024-02-03T12:15:00Z';
    const a=await create([columns('EMPATE','Pendente')],at);
    const b=await create([columns('EMPATE','Concluído')],at);
    await publishImport(actor,a.id);
    expect(await publishImport(actor,b.id)).toMatchObject({status:'PREVIEW',stats:{conflicts:1}});
    expect((await lookup('EMPATE')).data.AD).toBe('Pendente');
    const later=await create([columns('EMPATE','Concluído',{60:'Extração posterior'})],'2024-02-03T12:16:00Z');
    expect((await publishImport(actor,later.id)).status).toBe('PUBLISHED');
    expect((await lookup('EMPATE')).data.AD).toBe('Concluído');
  });
  it('mantém a última observação operacional quando chega um histórico mais recente apenas para aquele documento',async()=>{
    const base=await create([columns('KEEP-CURRENT','Em Transferência',{53:'CURRENT-TRIP',57:'FEC - SSA'})],'2024-02-09');
    await publishImport(actor,base.id);
    const incremental=await create([columns('ANOTHER','Em Transferência')],'2024-02-11');
    await publishImport(actor,incremental.id);
    const history=await create([columns('KEEP-CURRENT','Pendente',{53:'ARCHIVED-TRIP',57:'FEC - SSA'})],'2024-02-10','historical');
    expect((await publishImport(actor,history.id)).status).toBe('PUBLISHED');
    expect(await lookup('KEEP-CURRENT')).toMatchObject({data:{BB:'CURRENT-TRIP',AD:'Em Transferência'},active:true,missing:false});
    expect(await db.$queryRaw`SELECT count(*)::int n FROM logistics_document_versions WHERE batch_id=${history.id}::uuid AND data->>'BB'='ARCHIVED-TRIP'`).toEqual([{n:1}]);
  });
  it('serializa uploads idênticos e remove somente a cópia gerenciada expirada',async()=>{
    const file=path.join(uploadDirectory,'expire-'+randomUUID()),another=path.join(uploadDirectory,'repeat-'+randomUUID());
    const data=headers.join(';')+'\n'+columns('EXPIRE-1','Pendente').join(';');
    await Promise.all([writeFile(file,data),writeFile(another,data)]);
    const [a,b]=await Promise.all([
      enqueue(actor,{path:file,originalname:'fonte.csv'},new Date('2024-02-01'),'incremental'),
      enqueue(actor,{path:another,originalname:'renomeado.csv'},new Date('2024-02-02'),'incremental'),
    ]);
    expect(a.id).toBe(b.id);
    expect([a.duplicate,b.duplicate].filter(Boolean)).toHaveLength(1);
    await processImport(a.id);
    await db.$executeRaw`UPDATE data_import_batches SET retained_until=now()-interval '1 day' WHERE id=${a.id}::uuid`;
    const managed=path.join(uploadDirectory,a.id);
    expect(existsSync(managed)).toBe(false);
    await purgeImportFiles();
    expect(existsSync(managed)).toBe(false);
    expect(await batchDetail(actor.branchId,a.id)).toMatchObject({status:'FAILED',stats:{stagingExpired:true},preview:[]});
  });
  it('preserva descarga local durante atualização corporativa e mostra ambas as fontes', async () => {
    const {unloading,changeDock}=await import('./yard');
    const {detail,documents}=await import('./queries');
    const trip='TEST-SOURCE-AUTHORITY';
    const initial=await create([columns('LOCAL-0009','Aguardando Descarregamento',{53:trip,22:'2024-03-05'})],'2024-03-01');
    await publishImport(actor,initial.id);
    const dock=await changeDock(actor,{name:'Doca autoridade de fonte'});
    const action=(action:string,extra={})=>unloading(actor,{trip,action,...extra},randomUUID(),true);
    await action('arrive');await action('assign',{dockId:dock.id});
    await action('start',{checker:'Conferente de teste',team:'Equipe de teste'});
    const update=await create([columns('LOCAL-0009','Aguardando Descarregamento',{53:trip,22:'2024-03-05',23:'2024-03-06'})],'2024-03-02');
    await publishImport(actor,update.id);
    const {items}=await documents(actor.branchId,{trip});
    expect(items[0]).toMatchObject({status:'Aguardando Descarregamento',localStatus:'Em descarregamento',physical:'Em descarregamento'});
    const evidence=await detail(actor,items[0].id);
    expect(evidence.deadlineHistory.changeCount).toBe(1);
    expect(evidence.events.map((e:any)=>e.kind)).toContain('start');
  });
  it('lê XLS legado e rejeita cabeçalho sem identidade obrigatória', async () => {
    const book = XLS.utils.book_new();
    const sheet = XLS.utils.aoa_to_sheet([headers, columns('0006', 'Pendente', { 21: 45000 })]);
    XLS.utils.book_append_sheet(book, sheet, 'base');
    const file = path.join(uploadDirectory, 'legacy.xls');
    await writeFile(file, XLS.write(book, { type: 'buffer', bookType: 'biff8' }));
    const rows = [];
    for await (const r of readLogistics(file, 'xls')) rows.push(r);
    expect(rows.find(r=>r.entry)?.entry?.data.V).toBe('2023-03-15T00:00:00');
    const csv = path.join(uploadDirectory, 'invalido.csv');
    await writeFile(csv, headers.filter(h=>h!=='Documento Logistica').join(';')+'\n'+Array(64).fill('x').join(';'));
    await expect(
      (async () => {
        for await (const _ of readLogistics(csv, 'csv')) {
        }
      })(),
    ).rejects.toThrow(/cabeçalho/i);
  });
  it('ignora fórmulas auxiliares sem cache e rejeita erro dentro dos campos logísticos',async()=>{
    const book=XLS.utils.book_new();
    const sheet=XLS.utils.aoa_to_sheet([Array(9).fill('Auxiliar').concat(headers),Array(9).fill('').concat(columns('AUX-1','Pendente'))]);
    sheet.A2={t:'n',f:'1+1'};
    XLS.utils.book_append_sheet(book,sheet,'RELATÓRIO BENNER');
    const file=path.join(uploadDirectory,'auxiliar.xlsx');
    await writeFile(file,XLS.write(book,{type:'buffer',bookType:'xlsx'}));
    const read=async()=>{const rows=[];for await(const row of readLogistics(file,'xlsx'))rows.push(row);return rows;};
    expect((await read()).find(r=>r.entry)?.entry?.data.E).toBe('AUX-1');
    sheet.AR2={t:'e',v:7};
    await writeFile(file,XLS.write(book,{type:'buffer',bookType:'xlsx'}));
    await expect(read()).rejects.toThrow(/Célula com erro/);
  });
  it('preserva campos ausentes, aceita ordem nova, mantém ausentes e reconstrói ao restaurar',async()=>{
    const initial=await create([columns('PARTIAL-1','Pendente',{60:'Observação preservada'}),columns('ABSENT-1','Pendente')],'2024-04-01');
    await publishImport(actor,initial.id);
    // Duplicate labels retain their party/driver context; move complete blocks instead of individual columns.
    const order=[...Array.from({length:40},(_,i)=>i+20),...Array(20).keys(),61,62];
    const file=path.join(uploadDirectory,'partial-'+randomUUID());
    const row=columns('PARTIAL-1','Em Transferência');
    await writeFile(file,[order.map(i=>headers[i]),order.map(i=>row[i])].map(r=>r.join(';')).join('\n'));
    const batch=await enqueue(actor,{path:file,originalname:'parcial.csv'} as any,new Date('2024-04-03'),'incremental');
    await processImport(batch.id);
    expect((await batchDetail(actor.branchId,batch.id)).stats).toMatchObject({inserted:0,changed:1,invalid:0});
    await publishImport(actor,batch.id);
    expect((await lookup('PARTIAL-1')).data).toMatchObject({AD:'Em Transferência',BI:'Observação preservada'});
    expect(await lookup('ABSENT-1')).toMatchObject({active:true,missing:false});
    const older=await create([columns('PARTIAL-1','Pendente',{60:'Histórico adicional'})],'2024-04-02','historical');
    await publishImport(actor,older.id);
    expect((await lookup('PARTIAL-1')).data).toMatchObject({AD:'Em Transferência',BI:'Histórico adicional'});
    await restoreImport(actor,older.id,'Reverter histórico adicional');
    expect((await lookup('PARTIAL-1')).data.BI).toBe('Observação preservada');
  });
  it('reprocessa o mesmo arquivo depois de uma falha',async()=>{
    const file=path.join(uploadDirectory,'retry-'+randomUUID());
    await writeFile(file,headers.join(';')+'\n'+columns('RETRY-1','Pendente').join(';'));
    const batch=await enqueue(actor,{path:file,originalname:'retomada.csv'} as any,new Date('2024-05-01'),'incremental');
    await rm(path.join(uploadDirectory,batch.id));await processImport(batch.id);
    expect((await batchDetail(actor.branchId,batch.id)).status).toBe('FAILED');
    await writeFile(file,headers.join(';')+'\n'+columns('RETRY-1','Pendente').join(';'));
    expect((await enqueue(actor,{path:file,originalname:'retomada.csv'} as any,new Date('2024-05-01'),'incremental')).id).toBe(batch.id);
    await processImport(batch.id);
    expect((await batchDetail(actor.branchId,batch.id)).status).toBe('PREVIEW');
  });
  it('prioriza chave fiscal e reconhece a identidade composta alternativa sem duplicar',async()=>{
    const prefix='3526110000000000010057001000000001100000000';
    const key=Array.from({length:10},(_,n)=>prefix+n).find(validFiscalKey)!;expect(key).toHaveLength(44);
    const first=await create([columns('FISCAL-A','Pendente',{6:'CT-e',62:key})],'2024-06-01');await publishImport(actor,first.id);
    const second=await create([columns('FISCAL-B','Em Transferência',{6:'CT-e',62:key})],'2024-06-02');
    expect(second.stats).toMatchObject({inserted:0,changed:1,conflicts:0});await publishImport(actor,second.id);
    const third=await create([columns('FISCAL-B','Aguardando Descarregamento',{6:'CT-e'})],'2024-06-03');
    expect(third.stats).toMatchObject({inserted:0,changed:1,conflicts:0});await publishImport(actor,third.id);
    const docs=await db.$queryRaw<any[]>`SELECT id,data FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND access_key=${key}`;
    expect(docs).toHaveLength(1);expect(docs[0].data).toMatchObject({E:'FISCAL-B',AD:'Aguardando Descarregamento'});
    const conflicting=await create([columns('ABSENT-1','Pendente',{6:'RPS',62:null}),columns('ABSENT-1','Pendente',{6:'CT-e',62:key})],'2024-06-04');
    // A composite identity already assigned to a different fiscal document is blocked.
    const other=await create([columns('FISCAL-C','Pendente',{6:'CT-e'})],'2024-06-04');await publishImport(actor,other.id);
    const collision=await create([columns('FISCAL-C','Pendente',{6:'CT-e',62:key})],'2024-06-05');
    expect(collision.stats.conflicts).toBe(1);expect((await publishImport(actor,collision.id)).status).toBe('PREVIEW');
    expect(conflicting.stats.valid).toBe(2);
  });
  it.skipIf(!dailySnapshots.every(([filename])=>existsSync(path.join(bennerDirectory,filename))))('importa os arquivos reais de 24 e 25/11, consolida NFs e preserva documentos ausentes',async()=>{
    let previous:string[]=[];
    for(const [filename,reference,valid,volumes] of dailySnapshots){
      const file=path.join(uploadDirectory,'real-'+randomUUID());await copyFile(path.join(bennerDirectory,filename),file);
      const batch=await enqueue(actor,{path:file,originalname:filename} as any,new Date(reference),'incremental');
      await processImport(batch.id);const preview=await batchDetail(actor.branchId,batch.id);
      expect(preview.status,JSON.stringify(preview.errors)).toBe('PREVIEW');
      expect(preview.stats,JSON.stringify(preview.errors)).toMatchObject({valid,volumes,invalid:0,conflicts:0,totalRows:1});
      if(filename.startsWith('base'))expect(preview.stats).toMatchObject({unknownVolumes:97,invoiceRowsConsolidated:1698,documentsWithInvoices:774,layout:{columns:66,recognized:62}});
      const published=await publishImport(actor,batch.id);expect(published.status).toBe('PUBLISHED');
      const rows=await db.$queryRaw<{id:string;volumes:number}[]>`SELECT document_id id,(data->>'AI')::int volumes FROM logistics_document_versions WHERE batch_id=${batch.id}::uuid`;
      expect(rows.length).toBe(valid);expect(rows.reduce((sum,r)=>sum+Number(r.volumes),0)).toBe(volumes);
      if(previous.length){const kept=await db.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM logistics_documents WHERE id=ANY(${previous}::uuid[]) AND active AND NOT missing`;expect(kept[0].n).toBe(previous.length);}
      previous=rows.map(r=>r.id);
    }
  },240000);
  it.skipIf(!existsSync(reference))(
    'publica a base corporativa no PostgreSQL e reimporta sem duplicação',
    async () => {
      const file = path.join(uploadDirectory, 'ref-' + randomUUID());
      await copyFile(reference, file);
      const date = new Date('2026-11-23T07:00:00-03:00');
      const [lastOperational]=await db.$queryRaw<{reference_at:Date}[]>`SELECT max(reference_at) reference_at FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' AND mode<>'historical'`;
      const importMode=lastOperational?.reference_at&&date<lastOperational.reference_at?'historical':'incremental';
      const batch = await enqueue(
        actor,
        { path: file, originalname: 'base.xlsx' } as any,
        date,
        importMode,
      );
      await processImport(batch.id);
      const detail = await batchDetail(actor.branchId, batch.id);
      expect(detail.status, JSON.stringify(detail.errors)).toBe('PREVIEW');
      expect(detail.stats).toMatchObject({
        valid: 8345,
        volumes: 58759,
        totalRows: 1,
        conflicts: 0,
        invalid: 0,
        noDeadline: 107,
      });
      await publishImport(actor, batch.id);
      const totals = await db.$queryRaw<
        any[]
      >`SELECT count(*)::int n,count(*) FILTER(WHERE data->>'G'='CT-e')::int cte,count(*) FILTER(WHERE data->>'G'='RPS')::int rps,sum((data->>'AI')::int)::int volumes,count(DISTINCT access_key)::int fiscais,min((SELECT count(*) FROM jsonb_object_keys(data)))::int campos,count(*) FILTER(WHERE data->>'G'='RPS' AND coalesce(data->>'W',data->>'X') IS NULL)::int AS "semPrazoRps" FROM logistics_document_versions WHERE batch_id=${batch.id}::uuid`;
      expect(totals[0]).toEqual({
        n: 8345,
        cte: 8140,
        rps: 205,
        volumes: 58759,
        fiscais: 8140,
        campos: 65,
        semPrazoRps: 107,
      });
      await copyFile(reference, file);
      expect(
        (
          await enqueue(
            actor,
            { path: file, originalname: 'base.xlsx' } as any,
            date,
            importMode,
          )
        ).id,
      ).toBe(batch.id);
      expect((await publishImport(actor, batch.id)).status).toBe('PUBLISHED');
      expect(
        (
          await db.$queryRaw<
            any[]
          >`SELECT count(*)::int n FROM logistics_document_versions WHERE batch_id=${batch.id}::uuid`
        )[0].n,
      ).toBe(8345);
      const { dashboard } = await import('./dashboard');
      const { trips, documents } = await import('./queries');
      const panel = await dashboard(actor.branchId);
      const tomorrow = await documents(actor.branchId, { filter: 'tomorrow' });
      expect(panel.metrics.find((m) => m.key === 'tomorrow')?.value).toBe(tomorrow.total);
      const fleet = await trips(actor.branchId, { horizon: 15 });
      expect(fleet.total).toBeGreaterThan(0);
      for (const t of fleet.items) {
        const buckets = Object.values(t.buckets) as { docs: number; volumes: number }[];
        expect(buckets.reduce((s, b) => s + b.docs, 0)).toBe(t.docs);
        expect(buckets.reduce((s, b) => s + b.volumes, 0)).toBe(t.volumes);
      }
    },
    240000,
  );
});
it.skipIf(process.env.SSA_LOAD_TEST !== 'true')(
  'publica 200 mil documentos de teste em lotes',
  async () => {
    const { appendFile } = await import('node:fs/promises');
    const file = path.join(uploadDirectory, 'volume-' + randomUUID());
    await writeFile(file, headers.join(';') + '\n');
    for (let first = 0; first < 200000; first += 1000) {
      const lines = Array.from({ length: 1000 }, (_, i) =>
        columns('MASSA-'+(first+i),'Em Transferência',{
          21:new Date(Date.UTC(2024,10,25)+(first+i)%365*86400000).toISOString().slice(0,10),
        }).join(';'),
      );
      await appendFile(file, lines.join('\n') + '\n');
    }
    const batch = await enqueue(
      actor,
      { path: file, originalname: 'massa.csv' } as any,
      new Date('2025-11-24T12:00:00Z'),
      'historical',
    );
    await processImport(batch.id);
    expect((await batchDetail(actor.branchId, batch.id)).stats).toMatchObject({
      valid: 200000,
      volumes: 1400000,
      invalid: 0,
      conflicts: 0,
    });
    const published = await publishImport(actor, batch.id);
    expect(published.status).toBe('PUBLISHED');
    expect(published.stats.inserted).toBe(200000);
    expect(await db.$queryRaw`SELECT count(DISTINCT left(data->>'V',10))::int days
      FROM logistics_documents WHERE historical_only AND data->>'E' LIKE 'MASSA-%'`).toEqual([{days:365}]);
    await db.$executeRaw`ANALYZE logistics_documents`;
    const [plan]=await db.$queryRaw<{ 'QUERY PLAN':any[] }[]>`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT id FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND active AND data->>'E'='MASSA-199999'`;
    console.info('Consulta exata em 200.000 documentos (ms):',plan['QUERY PLAN'][0]['Execution Time']);
    expect(plan['QUERY PLAN'][0].Plan['Actual Rows']).toBe(1);
  },
  600000,
);
it('publica ao selecionar o arquivo, mantém o login e recupera o histórico sem o original',async()=>{
  const file=path.join(uploadDirectory,randomUUID());
  await writeFile(file,headers.join(';')+'\n'+columns('AUTOR-RECENTE','Entregue').join(';'));
  const batch=await enqueue(actor,{path:file,originalname:'entregas.csv'},new Date('2026-11-26T17:00:00Z'),'incremental',undefined,true,false,{referenceSource:'file'});
  await processImport(batch.id);
  expect(await batchDetail(actor.branchId,batch.id)).toMatchObject({status:'PUBLISHED',responsible:actor.name,username:actor.username});
  expect(existsSync(path.join(uploadDirectory,batch.id))).toBe(false);
  await writeFile(file,headers.join(';')+'\n'+columns('AUTOR-RECENTE','Pendente').join(';'));
  const old=await enqueue(actor,{path:file,originalname:'antigo.csv'},new Date('2025-01-01'),'incremental',undefined,true,false,{referenceSource:'file'});
  await processImport(old.id);
  expect(await batchDetail(actor.branchId,old.id)).toMatchObject({mode:'historical',status:'PUBLISHED'});
  expect((await lookup('AUTOR-RECENTE')).data.AD).toBe('Entregue');
});
const deliverySnapshot = process.env.SSA_DELIVERY_20261127_XLSX;
it('aceita status de planilha mais recente que cita ocorrência anterior',async()=>{
  const previous=await create([columns('REDISTRIB','Pendente',{38:'2026-11-25T18:30:00'})],'2026-11-26T19:00:00Z');
  await publishImport(actor,previous.id);
  const file=path.join(uploadDirectory,randomUUID());
  await writeFile(file,headers.join(';')+'\n'+columns('REDISTRIB','Aguardando Redistribuição',{38:'2026-11-03T14:12:02'}).join(';'));
  const batch=await enqueue(actor,{path:file,originalname:'atualizacao.csv'},new Date('2026-11-26T20:00:00Z'),'incremental',undefined,true,false,{referenceSource:'workbook'});
  await processImport(batch.id);
  expect(await batchDetail(actor.branchId,batch.id)).toMatchObject({status:'PUBLISHED',stats:{conflicts:0}});
  expect((await lookup('REDISTRIB')).data.AD).toBe('Aguardando Redistribuição');
});
it.skipIf(!deliverySnapshot)('confere e publica a extração de entrega de 27/11 em base isolada', async () => {
  const file = path.join(uploadDirectory, randomUUID());
  await copyFile(deliverySnapshot!, file);
  const batch = await enqueue(actor, { path: file, originalname: 'entrega.xlsx' },
    new Date('2026-11-27T00:08:00-03:00'), 'incremental');
  await processImport(batch.id);
  const preview = await batchDetail(actor.branchId, batch.id);
  expect(preview.stats).toMatchObject({ valid: 11845, volumes: 64577, totalRows: 1, invalid: 0, conflicts: 0 });
  expect((await publishImport(actor, batch.id)).status).toBe('PUBLISHED');
}, 180000);

it('substitui o lote operacional da Torre e mantém a descarga física separada', async () => {
  const {trips,documents,tripDetail}=await import('./queries');
  const route={57:'FEC - SSA'};
  const first=await create([
    columns('TORRE-A','Em Descarregamento',{...route,53:'TORRE-A'}),
    columns('TORRE-B','Em Descarregamento',{...route,53:'TORRE-B'}),
    columns('TORRE-B-ANTIGO','Em Descarregamento',{...route,53:'TORRE-B'}),
  ],'2030-01-01T12:00:00Z');
  expect((await publishImport(actor,first.id)).status).toBe('PUBLISHED');

  const query={importScope:'latest',q:'TORRE-',sort:'trip'};
  const read=()=>trips(actor.branchId,query);
  const initial=await read();
  expect(initial.bennerPublication?.id).toBe(first.id);
  expect(initial.unloadingSources?.bennerTrips).toEqual(['TORRE-A','TORRE-B']);
  const existingPortalTrips=initial.unloadingSources?.portalTrips??[];

  const next=await create([columns('TORRE-B','Em Descarregamento',{...route,53:'TORRE-B'})],'2030-01-02T12:00:00Z');
  expect(next.status).toBe('PREVIEW');
  expect((await read()).bennerPublication?.id).toBe(first.id);
  await db.$executeRaw`INSERT INTO ssa_unloading(branch_id,trip,status,expected,documents,driver,tractor,trailers,started_at)
    VALUES(${actor.branchId}::uuid,'TORRE-PATIO','unloading',0,0,'','','',now())`;

  expect((await publishImport(actor,next.id)).status).toBe('PUBLISHED');
  const updated=await read();
  expect(updated.bennerPublication?.id).toBe(next.id);
  expect(updated.items.map(row=>row.trip)).toEqual(['TORRE-B']);
  expect(updated.unloadingSources?.bennerTrips).toEqual(['TORRE-B']);
  expect(updated.unloadingSources?.portalTrips).toEqual(expect.arrayContaining([
    ...existingPortalTrips,expect.objectContaining({trip:'TORRE-PATIO',paused:false}),
  ]));
  expect(await lookup('TORRE-A')).toMatchObject({active:true,missing:false});
  expect((await documents(actor.branchId,{tripQuery:new URLSearchParams(query).toString()})).total).toBe(1);
  expect((await tripDetail(actor,'TORRE-B',query)).documents.total).toBe(1);

  const historical=await create([columns('TORRE-A','Em Descarregamento',{...route,53:'TORRE-A'})],
    '2030-01-01T18:00:00Z','historical');
  expect((await publishImport(actor,historical.id)).status).toBe('PUBLISHED');
  expect((await read()).bennerPublication?.id).toBe(next.id);

  await db.$executeRaw`UPDATE ssa_unloading SET status='paused' WHERE branch_id=${actor.branchId}::uuid AND trip='TORRE-PATIO'`;
  expect((await read()).unloadingSources?.portalTrips).toContainEqual(expect.objectContaining({trip:'TORRE-PATIO',paused:true}));
  await db.$executeRaw`UPDATE ssa_unloading SET status='finished',finished_at=now() WHERE branch_id=${actor.branchId}::uuid AND trip='TORRE-PATIO'`;
  expect((await read()).unloadingSources?.portalTrips).toEqual(existingPortalTrips);
}, 90000);
