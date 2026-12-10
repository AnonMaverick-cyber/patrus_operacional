import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { db, Tx } from '../db';
import { Actor,authorize,can } from '../access';
import { audit } from '../ledger';
import { config } from '../config';
import { ensure } from '../validation';
import { schedulingImpact } from './scheduling-imports-impact';
import type { SchedulingProfile } from './scheduling-imports-layout';
import { columns, readLogistics, StageRow } from './import-reader';
import {consolidateInvoices} from './import-invoices';
import {reconcileBennerUnloading} from './unload-reconciliation';
import {importFormat} from '../import-format';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

export const uploadDirectory = path.join(config.storage, 'ssa-imports');
type Batch = {
  id: string;
  branch_id: string;
  filename: string;
  extension: string;
  mode: string;
  reference_at: Date;
  status: string;
  stats: any;
  lease: string;
  published_at: Date | null;
  sheet_name:string|null;
  auto_publish:boolean;
  actor_id:string;
  reference_source:string;
};
const processingState = Prisma.sql`CASE
 WHEN status<>'PROCESSING' THEN NULL
 WHEN lease IS NULL THEN 'QUEUED'
 WHEN updated_at<now()-interval '10 minutes' THEN 'RECOVERING'
 ELSE 'ACTIVE' END`;
export { processingState };
const publicFields = Prisma.sql`id,branch_id,filename,mode,reference_at,created_at,published_at,updated_at,status,stats,sheet_name,auto_publish,
 ${processingState} AS processing_state,
 file_hash,file_bytes::double precision,source,coverage_from::text,coverage_to::text,retained_until,
 actor_name AS responsible,actor_username AS username,reference_source`;
// Publication and rollback hold the same branch lock. Staging holds the
// batch row and rechecks the lease at each write. A large import needs no
// serializable predicate locks on every history/content row.
const transaction=<T>(work:(tx:Tx)=>Promise<T>,timeout=30000)=>
 db.$transaction(work,{isolationLevel:'ReadCommitted',maxWait:15000,timeout});
const sourcePatch=Prisma.sql`CASE WHEN s.source_fields IS NULL OR cardinality(s.source_fields)=${columns.length} THEN s.data
 ELSE (SELECT coalesce(jsonb_object_agg(k,v),'{}') FROM jsonb_each(s.data) e(k,v) WHERE k=ANY(s.source_fields)) END`;
function retentionDays(key:string,fallback:number){
 const days=Number(process.env[key]??fallback);
 return Number.isInteger(days)&&days>=1&&days<=3650?days:fallback;
}

export async function purgeImportFiles(){
 const files=await readdir(uploadDirectory,{withFileTypes:true}).catch(error=>{
  if(error.code==='ENOENT')return [];
  throw error;
 });
 for(const file of files){
  if(!file.isFile()||!/^(upload-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(file.name))continue;
  const filename=path.join(uploadDirectory,file.name);
  const info=await stat(filename).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if(!info)continue;
  await transaction(async tx=>{
   const id=file.name.replace(/^upload-/,'');
   const [settled]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM data_import_batches
     WHERE id=${id}::uuid AND status<>'PROCESSING' FOR UPDATE SKIP LOCKED`;
   if(settled){await rm(filename,{force:true});return;}
   if(Date.now()-info.mtimeMs<86400000)return;
   const [known]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM data_import_batches WHERE id=${id}::uuid`;
   if(!known)await rm(filename,{force:true});

  });
 }
 await transaction(async tx=>{
  const expired=await tx.$queryRaw<{id:string}[]>`SELECT id FROM data_import_batches
    WHERE status IN ('FAILED','PREVIEW') AND coalesce(retained_until,updated_at+${retentionDays('SSA_IMPORT_PREVIEW_DAYS',14)}*interval '1 day')<=now()
    AND stats->>'stagingExpired' IS DISTINCT FROM 'true'
    ORDER BY updated_at LIMIT 20 FOR UPDATE SKIP LOCKED`;
  if(!expired.length)return;
  const ids=expired.map(row=>row.id);
  await tx.$executeRaw`DELETE FROM data_import_staging WHERE batch_id=ANY(${ids}::uuid[])`;
  await tx.$executeRaw`UPDATE data_import_batches SET status='FAILED',auto_publish=false,stats=stats||'{"stagingExpired":true}'::jsonb WHERE id=ANY(${ids}::uuid[])`;
 },120000);
}
async function detail(branch: string, id: string, tx: Tx = db) {
  const [batch] = await tx.$queryRaw<
    Batch[]
  >`SELECT ${publicFields} FROM data_import_batches WHERE id=${id}::uuid AND branch_id=${branch}::uuid`;
  if (!batch) throw new NotFoundException('Lote não encontrado.');
  const errors =
    await tx.$queryRaw`SELECT row_no,kind,reason FROM data_import_errors WHERE batch_id=${id}::uuid ORDER BY row_no LIMIT 200`;
  const preview =
    await tx.$queryRaw`SELECT row_no,data->>'E' AS number,data->>'G' AS type,data->'AI' AS volumes,data->>'AD' AS status,data->>'AE' AS branch FROM data_import_staging WHERE batch_id=${id}::uuid ORDER BY row_no LIMIT 8`;
  return { ...batch, errors, preview };
}
export const batchDetail = detail;
export async function listImports(branch: string) {
  return db.$queryRaw`SELECT ${publicFields} FROM data_import_batches WHERE branch_id=${branch}::uuid ORDER BY created_at DESC LIMIT 100`;
}
export async function enqueue(
  actor: Actor,
  file: Pick<Express.Multer.File,'originalname'|'path'>,
  reference: Date,
  mode: string,
  sheetName?:string,
  autoPublish = false,
  fullCoverageConfirmed = false,
  options:{coverageFrom?:string;coverageTo?:string;reviewRequired?:boolean;template?:SchedulingProfile;source?:'FILE'|'BENNER';reprocess?:boolean;referenceSource?:string}={},
) {
  ensure(mode !== 'full' || fullCoverageConfirmed, 'Full operational snapshot requires a coverage confirmation.');
  const id = randomUUID(),
    privatePath = path.join(uploadDirectory, id);
  let linked = false;
  try {
    const extension=importFormat(file.originalname);
    ensure(!options.reprocess||['ADMIN','SUPERADMIN'].includes(actor.role),'Reprocessamento restrito à administração.');
    const {size}=await stat(file.path);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file.path)) hash.update(chunk);
    const digest = hash.digest('hex');
    await mkdir(uploadDirectory, { recursive: true, mode: 0o700 });
    await rename(file.path, privatePath);
    const r=await transaction(async tx=>{
      await lockBranch(tx,actor.branchId);
      if(!options.reprocess){
        const [previous]=await tx.$queryRaw<{id:string;status:string}[]>`SELECT id,status FROM data_import_batches
          WHERE branch_id=${actor.branchId}::uuid AND file_hash=${digest} AND status IN ('PROCESSING','PREVIEW','PUBLISHED','REVERTED')
          ORDER BY (status='PUBLISHED') DESC,created_at DESC LIMIT 1`;
        if(previous){
          // A second upload may complete a valid incremental preview produced before automatic publication.
          if(autoPublish && previous.status==='PREVIEW' && mode==='incremental'){
            const prior=await tx.$queryRaw<{actor_id:string;actor_username:string}[]>`SELECT actor_id,actor_username FROM data_import_batches WHERE id=${previous.id}::uuid FOR UPDATE`;
            const promoted=await tx.$executeRaw`UPDATE data_import_batches b SET auto_publish=true,
              actor_id=${actor.id}::uuid,actor_name=(SELECT name FROM users WHERE id=${actor.id}::uuid),
              actor_username=(SELECT username FROM users WHERE id=${actor.id}::uuid)
              WHERE b.id=${previous.id}::uuid AND b.mode='incremental' AND NOT b.auto_publish AND NOT (b.stats ? 'reviewRequired') AND b.status='PREVIEW'
              AND (stats->>'valid')::int>0 AND NOT EXISTS (SELECT FROM data_import_errors e WHERE e.batch_id=b.id)`;
            if(promoted)await audit(tx,actor,'SUBMIT','operational',previous.id,{filename:path.basename(file.originalname),previewAuthor:prior[0]});
          }
          return {...previous,duplicate:true};
        }
      }
      if(options.referenceSource && options.referenceSource!=='declared' && mode==='incremental'){
        const [latest]=await tx.$queryRaw<{reference:Date|null}[]>`SELECT max(reference_at) AS reference FROM data_import_batches
          WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' AND mode<>'historical'`;
        if(latest.reference && reference<latest.reference)mode='historical';
      }
      const [row]=await tx.$queryRaw<{id:string;status:string}[]>`INSERT INTO data_import_batches(id,branch_id,actor_id,filename,extension,file_hash,file_bytes,mode,reference_at,sheet_name,auto_publish,source,coverage_from,coverage_to,reference_source,actor_name,actor_username)
        VALUES (${id}::uuid,${actor.branchId}::uuid,${actor.id}::uuid,${path.basename(file.originalname)},${extension},${digest},${size},${mode},${reference},${sheetName||null},${autoPublish},${options.source||'FILE'},${options.coverageFrom||null}::date,${options.coverageTo||null}::date,${options.referenceSource||'declared'},(SELECT name FROM users WHERE id=${actor.id}::uuid),(SELECT username FROM users WHERE id=${actor.id}::uuid))
        ON CONFLICT(branch_id,file_hash,reference_at,mode,(coalesce(sheet_name,''))) DO UPDATE SET file_hash=EXCLUDED.file_hash RETURNING id,status`;
      if(row.status==='FAILED'){
        await rename(privatePath,path.join(uploadDirectory,row.id));
        await tx.$executeRaw`UPDATE data_import_batches SET status='PROCESSING',stats='{}',lease=NULL,retained_until=NULL,auto_publish=${autoPublish},actor_id=${actor.id}::uuid,actor_name=(SELECT name FROM users WHERE id=${actor.id}::uuid),actor_username=(SELECT username FROM users WHERE id=${actor.id}::uuid),reference_source=${options.referenceSource||'declared'},file_bytes=${size},updated_at=now() WHERE id=${row.id}::uuid`;
      }
      if(options.reviewRequired && (row.id===id || row.status==='FAILED'))
        await tx.$executeRaw`UPDATE data_import_batches SET stats=stats||${JSON.stringify({reviewRequired:true,template:options.template})}::jsonb WHERE id=${row.id}::uuid`;
      if(fullCoverageConfirmed&&(row.id===id||row.status==='FAILED'))await tx.$executeRaw`UPDATE data_import_batches SET stats=jsonb_set(stats,'{fullCoverageConfirmed}','true'::jsonb,true) WHERE id=${row.id}::uuid`;
      return {...row,duplicate:row.id!==id&&row.status!=='FAILED'};
    });
    linked = r.id === id;
    return {...await detail(actor.branchId,r.id),duplicate:r.duplicate};
  } finally {
    await rm(file.path, { force: true });
    if (!linked) await rm(privatePath, { force: true });
  }
}

export async function enqueueBennerExport(actor:Actor,stream:Readable,input:{name:string;reference:Date;sheet?:string}){
 authorize(actor,'operational','import');
 ensure(Number.isFinite(+input.reference)&&+input.reference<=Date.now()+60000,'Referência Benner inválida.');
 importFormat(input.name);
 await mkdir(uploadDirectory,{recursive:true,mode:0o700});
 const work=path.join(uploadDirectory,'upload-'+randomUUID());
 let bytes=0;
 const limit=Math.min(512,Number(process.env.SSA_IMPORT_MAX_MB)||160)*1024**2;
 const cap=new Transform({transform(chunk,_encoding,done){
   bytes+=chunk.length;
   done(bytes>limit?new Error('Arquivo excede o limite de importação.'):null,bytes<=limit?chunk:undefined);
 }});
 try{
  await pipeline(stream,cap,createWriteStream(work,{flags:'wx',mode:0o600}));
  return await enqueue(actor,{path:work,originalname:input.name},input.reference,'incremental',input.sheet,true,false,{source:'BENNER'});
 }finally{await rm(work,{force:true});}
}
type Stats = {
  records: number;
  totalRows: number;
  outOfScope: number;
  repeatedHeaders: number;
  valid: number;
  invalid: number;
  duplicates: number;
  volumes: number;
  conflicts: number;
  noDeadline: number;
  branches: Record<string, number>;
  statuses: Record<string, number>;
  periodStart: string | null;
  periodEnd: string | null;
  layout?:unknown;
  unknownVolumes?:number;
  invoiceRowsConsolidated?:number;
  documentsWithInvoices?:number;
  inserted?:number;
  changed?:number;
  unchanged?:number;
  older?:number;
  fullCoverageConfirmed?:boolean;
  trips?:number;
  reviewRequired?:boolean;
  template?:SchedulingProfile;
};
function emptyStats(): Stats {
  return {
    records: 0,
    totalRows: 0,
    outOfScope: 0,
    repeatedHeaders: 0,
    valid: 0,
    invalid: 0,
    duplicates: 0,
    volumes: 0,
    conflicts: 0,
    noDeadline: 0,
    branches: {},
    statuses: {},
    periodStart: null,
    periodEnd: null,
  };
}

async function detectConflicts(tx: Tx, id: string, branch: string) {
  await tx.$executeRaw`INSERT INTO logistics_document_identities
    SELECT DISTINCT d.branch_id,d.composite_key,d.id FROM data_import_staging s
    JOIN logistics_documents d ON d.branch_id=${branch}::uuid AND d.composite_key=s.composite_key
    LEFT JOIN logistics_document_identities i ON i.branch_id=d.branch_id AND i.composite_key=d.composite_key
    WHERE s.batch_id=${id}::uuid AND i.document_id IS NULL ON CONFLICT DO NOTHING`;
  await tx.$executeRaw`DELETE FROM data_import_errors WHERE batch_id=${id}::uuid AND kind='IDENTITY'`;
  await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT s.batch_id,s.row_no,'IDENTITY','Chave fiscal e identidade composta incompatíveis. Conferir o cadastro antes da publicação.'
    FROM data_import_staging s
    LEFT JOIN logistics_document_identities i ON i.branch_id=${branch}::uuid AND i.composite_key=s.composite_key
    LEFT JOIN logistics_documents c ON c.id=i.document_id
    LEFT JOIN logistics_documents f ON f.branch_id=${branch}::uuid AND f.access_key=s.access_key
    WHERE s.batch_id=${id}::uuid AND ((f.id IS NOT NULL AND c.id IS NOT NULL AND c.id<>f.id)
      OR (c.access_key IS NOT NULL AND s.access_key IS NOT NULL AND s.access_key<>c.access_key))`;
  await tx.$executeRaw`WITH matched AS MATERIALIZED (
    SELECT same.row_no,coalesce(f.id,c.document_id) document_id FROM data_import_staging same
    LEFT JOIN logistics_document_identities c ON c.branch_id=${branch}::uuid AND c.composite_key=same.composite_key
    LEFT JOIN logistics_documents f ON f.branch_id=${branch}::uuid AND f.access_key=same.access_key
    WHERE same.batch_id=${id}::uuid
  ) UPDATE data_import_staging s SET document_id=m.document_id FROM matched m
    WHERE s.batch_id=${id}::uuid AND s.row_no=m.row_no AND s.document_id IS DISTINCT FROM m.document_id`;
  await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT batch_id,row_no,'IDENTITY','Mais de uma linha aponta para o mesmo documento já cadastrado.'
    FROM (SELECT batch_id,row_no,count(*) OVER(PARTITION BY document_id) n FROM data_import_staging
      WHERE batch_id=${id}::uuid AND document_id IS NOT NULL) s WHERE n>1 ON CONFLICT DO NOTHING`;
  await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT s.batch_id,s.row_no,'IDENTITY','Mesmo documento e horário de extração com status diferentes. Confira o status na fonte e a data real de cada relatório.'
    FROM data_import_staging s JOIN data_import_batches b ON b.id=s.batch_id
    JOIN logistics_documents d ON d.id=s.document_id
    WHERE s.batch_id=${id}::uuid AND b.mode<>'historical' AND d.active AND NOT d.historical_only
      AND d.reference_at=b.reference_at AND d.data->>'AD' IS DISTINCT FROM s.data->>'AD'
    ON CONFLICT DO NOTHING`;
  await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT b.id,s.row_no,'IDENTITY','O status diverge e as datas de ocorrência ou entrega não confirmam a atualização. Confira a exportação na origem.'
    FROM data_import_staging s JOIN data_import_batches b ON b.id=s.batch_id JOIN logistics_documents d ON d.id=s.document_id
    WHERE b.id=${id}::uuid AND b.mode='incremental' AND b.reference_source='file'
      AND d.active AND NOT d.historical_only AND b.reference_at>=d.reference_at
      AND d.data->>'AD' IS DISTINCT FROM s.data->>'AD'
      AND coalesce(greatest(s.data->>'AM',s.data->>'Y'),'') <= coalesce(greatest(d.data->>'AM',d.data->>'Y'),'')
    ON CONFLICT DO NOTHING`;

}
async function changeCounts(tx:Tx,id:string,reference:Date){
 const [counts]=await tx.$queryRaw<any[]>`SELECT count(*) FILTER(WHERE d.id IS NULL OR NOT d.active)::int inserted,
 count(*) FILTER(WHERE d.active AND d.reference_at<=${reference} AND (d.data||patch.value,d.extra||s.source_extra) IS DISTINCT FROM (d.data,d.extra))::int changed,
 count(*) FILTER(WHERE d.active AND d.reference_at<=${reference} AND (d.data||patch.value,d.extra||s.source_extra) IS NOT DISTINCT FROM (d.data,d.extra))::int unchanged,
 count(*) FILTER(WHERE d.active AND d.reference_at>${reference})::int older
 FROM data_import_staging s LEFT JOIN logistics_documents d ON d.id=s.document_id
 CROSS JOIN LATERAL (SELECT ${sourcePatch} value) patch
 WHERE s.batch_id=${id}::uuid`;
 return counts;
}
export async function processImport(id?: string) {
  // A committed preview survives a server restart between validation and publication.
  if (!id && await publishNextAutomatic()) return true;
  const lease = randomUUID();
  const [batch] = await db.$queryRaw<
    Batch[]
  >`UPDATE data_import_batches SET lease=${lease}::uuid,updated_at=now() WHERE id=(
    SELECT id FROM data_import_batches WHERE status='PROCESSING' AND (lease IS NULL OR updated_at<now()-interval '10 minutes')
    AND (${id ?? null}::uuid IS NULL OR id=${id ?? null}::uuid) ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`;
  if (!batch) return false;
  const stats = emptyStats(),
    file = path.join(uploadDirectory, batch.id);
  if(batch.stats?.reviewRequired) {
    stats.reviewRequired=true;
    stats.template=batch.stats.template;
  }
  if(batch.stats?.fullCoverageConfirmed)stats.fullCoverageConfirmed=true;
  let sourceFields:string[]=[];
  let entries: Omit<StageRow,'source_fields'>[] = [],
    issues: { row_no: number; reason: string }[] = [];
  const protect = async (tx: Tx) => {
    const count =
      await tx.$executeRaw`UPDATE data_import_batches SET updated_at=now(),stats=${JSON.stringify(stats)}::jsonb WHERE id=${batch.id}::uuid AND lease=${lease}::uuid`;
    ensure(count === 1, 'Processamento transferido para outro worker.');
  };
  const flush = async () => {
    await transaction(async (tx) => {
      await protect(tx);
      if (entries.length)
        await tx.$executeRaw`INSERT INTO data_import_staging(batch_id,row_no,composite_key,access_key,data,source_fields,source_extra)
    SELECT ${batch.id}::uuid,r.row_no,r.composite_key,r.access_key,r.data,ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(sourceFields)}::jsonb)),r.source_extra
    FROM jsonb_to_recordset(${JSON.stringify(entries)}::jsonb) AS r(row_no int,composite_key text,access_key text,data jsonb,source_extra jsonb)`;
      if (issues.length)
        await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT ${batch.id}::uuid,row_no,'INVALID',reason FROM jsonb_to_recordset(${JSON.stringify(issues)}::jsonb) AS r(row_no int,reason text)`;
    });
    entries = [];
    issues = [];
  };
  try {
    await transaction(async (tx) => {
      await protect(tx);
      await tx.$executeRaw`DELETE FROM data_import_staging WHERE batch_id=${batch.id}::uuid`;
      await tx.$executeRaw`DELETE FROM data_import_errors WHERE batch_id=${batch.id}::uuid`;
    });
    for await (const line of readLogistics(file, batch.extension,batch.sheet_name||undefined,stats.template?.aliases)) {
      if(line.kind==='schema')stats.layout=line.layout;
      else if (line.kind === 'total') stats.totalRows++;
      else if (line.kind === 'header') stats.repeatedHeaders++;
      else {
        stats.records++;
        if (line.kind === 'outside') stats.outOfScope++;
        if (line.kind === 'invalid') {
          stats.invalid++;
          issues.push({ row_no: line.row, reason: line.reason! });
        }
        if (line.entry) {
          const {source_fields,...entry}=line.entry;
          sourceFields=source_fields??columns;
          entries.push(entry);
        }
      }
      if (entries.length + issues.length >= 1000 || line.row % 5000 === 0) await flush();
    }
    await flush();
    await transaction(async (tx) => {
      await protect(tx);
      // Identical repeated rows are harmless. Every differing instance of an identity is held.
      stats.duplicates =
        await tx.$executeRaw`WITH collisions AS (
          SELECT composite_key FROM data_import_staging WHERE batch_id=${batch.id}::uuid GROUP BY composite_key HAVING count(*)>1
        ), repeated AS MATERIALIZED (SELECT row_no,row_number() OVER(
          PARTITION BY s.composite_key,access_key,ssa_digest(jsonb_build_object('data',data,'extra',source_extra,'fields',source_fields))
          ORDER BY row_no) n FROM data_import_staging s JOIN collisions USING(composite_key) WHERE s.batch_id=${batch.id}::uuid)
    DELETE FROM data_import_staging s USING repeated r WHERE s.batch_id=${batch.id}::uuid AND s.row_no=r.row_no AND r.n>1`;
      if((stats.layout as any)?.invoiceDetail)Object.assign(stats,await consolidateInvoices(tx,batch.id));
      await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason)
    SELECT batch_id,row_no,'DUPLICATE_CONFLICT','Identificação repetida com dados divergentes no arquivo.'
    FROM (SELECT batch_id,row_no,access_key,count(*) OVER(PARTITION BY composite_key) nc,count(*) OVER(PARTITION BY access_key) nf
      FROM data_import_staging WHERE batch_id=${batch.id}::uuid) x WHERE nc>1 OR (access_key IS NOT NULL AND nf>1)`;
      await detectConflicts(tx, batch.id, batch.branch_id);
      const [counts] = await tx.$queryRaw<
        any[]
      >`SELECT count(*)::int valid,COALESCE(sum((data->>'AI')::bigint),0)::float8 volumes,
    count(*) FILTER (WHERE COALESCE(data->>'X',data->>'W') IS NULL)::int AS "noDeadline",
    count(*) FILTER (WHERE data->>'AI' IS NULL)::int AS "unknownVolumes",count(DISTINCT nullif(trim(data->>'BB'),''))::int trips,
    min(data->>'V') AS "periodStart",max(data->>'V') AS "periodEnd" FROM data_import_staging WHERE batch_id=${batch.id}::uuid`;
      Object.assign(stats, counts);
      Object.assign(stats,await changeCounts(tx,batch.id,batch.reference_at));
      if (stats.reviewRequired) Object.assign(stats,await schedulingImpact(tx,batch.id,sourcePatch));
      const branches = await tx.$queryRaw<
        any[]
      >`SELECT COALESCE(data->>'AE','Sem filial') name,count(*)::int n FROM data_import_staging WHERE batch_id=${batch.id}::uuid GROUP BY 1`;
      const statuses = await tx.$queryRaw<
        any[]
      >`SELECT COALESCE(data->>'AD','Sem status') name,count(*)::int n FROM data_import_staging WHERE batch_id=${batch.id}::uuid GROUP BY 1`;
      stats.branches = Object.fromEntries(branches.map((b) => [b.name, b.n]));
      stats.statuses = Object.fromEntries(statuses.map((b) => [b.name, b.n]));
      const [conflicts] = await tx.$queryRaw<
        any[]
      >`SELECT count(DISTINCT row_no)::int n FROM data_import_errors WHERE batch_id=${batch.id}::uuid AND kind IN ('DUPLICATE_CONFLICT','IDENTITY')`;
      stats.conflicts = conflicts.n;
      await tx.$executeRaw`UPDATE data_import_batches SET status='PREVIEW',stats=${JSON.stringify(stats)}::jsonb,lease=NULL,
        retained_until=now()+${retentionDays('SSA_IMPORT_PREVIEW_DAYS',14)}*interval '1 day',updated_at=now() WHERE id=${batch.id}::uuid`;
    }, 120000);
  } catch (e: any) {
    const reason =
      e instanceof Error && (e as any).status === 400
        ? e.message
        : 'Falha ao ler o arquivo ou processar a área temporária.';
    await transaction(async (tx) => {
      await protect(tx);
      await tx.$executeRaw`INSERT INTO data_import_errors(batch_id,row_no,kind,reason) VALUES (${batch.id}::uuid,0,'FILE',${reason})`;
      await tx.$executeRaw`UPDATE data_import_batches SET status='FAILED',lease=NULL,retained_until=now()+${retentionDays('SSA_IMPORT_FAILED_DAYS',7)}*interval '1 day',updated_at=now() WHERE id=${batch.id}::uuid`;
    });
  }
  // A retry of a failed batch installs a new file under the same ID. Lock before discarding the old copy.
  await transaction(async tx=>{
    const [state]=await tx.$queryRaw<{status:string}[]>`SELECT status FROM data_import_batches WHERE id=${batch.id}::uuid FOR UPDATE`;
    if(state && state.status!=='PROCESSING')await rm(file,{force:true});
  }).catch(()=>console.warn('O worker repetirá a limpeza do arquivo temporário.'));
  if (batch.auto_publish) await publishNextAutomatic(batch.id);
  return true;
}

async function publishNextAutomatic(id?:string) {
  const [batch] = await db.$queryRaw<Batch[]>`SELECT * FROM data_import_batches b
    WHERE auto_publish AND status='PREVIEW' AND (stats->>'valid')::int>0
    AND NOT EXISTS (SELECT 1 FROM data_import_errors e WHERE e.batch_id=b.id)
    AND (${id??null}::uuid IS NULL OR id=${id??null}::uuid) ORDER BY created_at LIMIT 1`;
  if (!batch) return false;
  const genericFailure = 'Não foi possível atualizar a base. Revise as inconsistências antes de tentar novamente.';
  let reason: string | undefined;
  try {
    const user=await db.user.findUniqueOrThrow({where:{id:batch.actor_id}});
    const result=await publishImport({...user,branchId:batch.branch_id},batch.id,true);
    if(result.status!=='PUBLISHED') reason=genericFailure;
  } catch (error) {
    reason=error instanceof ForbiddenException
      ? 'A permissão de quem enviou o lote mudou. Um usuário autorizado pode revisar e publicar a prévia.'
      : error instanceof BadRequestException ? error.message : genericFailure;
  }
  if (reason) {
    // Keep the validated staging data available for explicit publication.
    await db.$executeRaw`UPDATE data_import_batches SET auto_publish=false,
      stats=stats||jsonb_build_object('publishError',${reason}::text),
      updated_at=now() WHERE id=${batch.id}::uuid AND status='PREVIEW'`;
  }
  return true;
}

async function lockBranch(tx: Tx, branch: string) {
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtext('ssa-logistics'),hashtext(${branch}))`;
}
async function projected(tx:Tx,branch:string,appendId?:string) {
  if(!appendId){
  // Derived missing observations are rebuilt when earlier evidence arrives or is reverted.
  await tx.$executeRaw`DELETE FROM logistics_document_observations v USING ssa_affected a,data_import_batches b
  WHERE v.document_id=a.id AND v.batch_id=b.id AND v.missing AND b.status='PUBLISHED'`;
  // Reapply only fields actually supplied, in source-reference order. This also
  // makes an out-of-order historical import and a rollback deterministic.
  await tx.$executeRaw`CREATE TEMP TABLE ssa_merged ON COMMIT DROP AS WITH RECURSIVE ordered AS (
    SELECT v.*,coalesce(v.source_data,v.data) patch,
    row_number() OVER(PARTITION BY v.document_id ORDER BY v.reference_at,b.published_at,v.batch_id) n
    FROM logistics_document_versions v JOIN ssa_affected a ON a.id=v.document_id
    JOIN data_import_batches b ON b.id=v.batch_id AND b.status='PUBLISHED' WHERE NOT v.missing
  ), merged AS (
    SELECT o.document_id,o.batch_id,o.n,
      (SELECT jsonb_object_agg(key,'null'::jsonb) FROM jsonb_object_keys(o.data) key)||o.patch data,o.source_extra extra FROM ordered o WHERE n=1
    UNION ALL SELECT o.document_id,o.batch_id,o.n,m.data||o.patch,m.extra||o.source_extra
    FROM ordered o JOIN merged m ON m.document_id=o.document_id AND o.n=m.n+1
  ) SELECT document_id,batch_id,payload,ssa_digest(payload) digest
    FROM merged CROSS JOIN LATERAL (SELECT jsonb_build_object('data',data,'extra',extra) payload) packed`;
  await tx.$executeRaw`INSERT INTO ssa_content(digest,payload)
    SELECT m.digest,m.payload FROM ssa_merged m LEFT JOIN ssa_content p ON p.digest=m.digest WHERE p.digest IS NULL
    ORDER BY m.digest ON CONFLICT DO NOTHING`;
  await tx.$executeRaw`UPDATE logistics_document_observations v SET state_digest=m.digest FROM ssa_merged m
    WHERE v.document_id=m.document_id AND v.batch_id=m.batch_id AND v.state_digest<>m.digest`;
  }
  await tx.$executeRaw`INSERT INTO logistics_document_observations(document_id,batch_id,reference_at,state_digest,composite_key,access_key,missing,received_at)
  SELECT a.id,b.id,b.reference_at,prior.state_digest,prior.composite_key,prior.access_key,true,b.published_at
  FROM data_import_batches b CROSS JOIN ssa_affected a JOIN LATERAL (
    SELECT v.*,p.payload->'data'->>'V' AS issued FROM logistics_document_observations v JOIN data_import_batches source ON source.id=v.batch_id
    JOIN ssa_content p ON p.digest=v.state_digest
    WHERE v.document_id=a.id AND NOT v.missing AND source.status='PUBLISHED' AND (v.reference_at,source.published_at)<=(b.reference_at,b.published_at)
    ORDER BY (source.mode='historical'),v.reference_at DESC,source.published_at DESC LIMIT 1
  ) prior ON true WHERE b.branch_id=${branch}::uuid AND b.mode='full' AND b.status='PUBLISHED'
  AND (${appendId||null}::uuid IS NULL OR b.id=${appendId||null}::uuid)
  AND (b.coverage_from IS NULL OR left(prior.issued,10) BETWEEN b.coverage_from::text AND b.coverage_to::text)
  AND NOT EXISTS (SELECT 1 FROM logistics_document_observations v WHERE v.document_id=a.id AND v.batch_id=b.id)`;
  await tx.$executeRaw`WITH latest AS (
   SELECT DISTINCT ON (v.document_id) v.* FROM logistics_document_versions v JOIN ssa_affected a ON a.id=v.document_id
   JOIN data_import_batches b ON b.id=v.batch_id AND b.status='PUBLISHED'
   WHERE (${appendId||null}::uuid IS NULL OR b.id=${appendId||null}::uuid)
   ORDER BY v.document_id,(b.mode='historical'),v.reference_at DESC,b.published_at DESC
  ) UPDATE logistics_documents d SET data=l.data,extra=l.extra,missing=l.missing,historical_only=(b.mode='historical'),reference_at=l.reference_at,active=true,
  updated_at=CASE WHEN (d.data,d.extra,d.missing,d.active,d.historical_only) IS DISTINCT FROM (l.data,l.extra,l.missing,true,(b.mode='historical')) THEN now() ELSE d.updated_at END,
  version=d.version+CASE WHEN (d.data,d.extra,d.missing,d.active,d.historical_only) IS DISTINCT FROM (l.data,l.extra,l.missing,true,(b.mode='historical')) THEN 1 ELSE 0 END
  FROM latest l JOIN data_import_batches b ON b.id=l.batch_id WHERE d.id=l.document_id AND (d.data,d.extra,d.missing,d.reference_at,d.active,d.historical_only) IS DISTINCT FROM (l.data,l.extra,l.missing,l.reference_at,true,(b.mode='historical'))`;
  if(!appendId)await tx.$executeRaw`UPDATE logistics_documents d SET active=false,updated_at=now(),version=version+1 FROM ssa_affected a
 WHERE a.id=d.id AND d.active AND NOT EXISTS (SELECT 1 FROM logistics_document_versions v JOIN data_import_batches b ON b.id=v.batch_id WHERE v.document_id=d.id AND b.status='PUBLISHED')`;
  await tx.$executeRaw`CREATE TEMP TABLE ssa_invoice_projection ON COMMIT DROP AS
    SELECT d.id AS document_id,n.invoice_number,n.series FROM ssa_affected a JOIN logistics_documents d ON d.id=a.id
    CROSS JOIN LATERAL ssa_invoice_links(d.data,d.extra) n WHERE d.active`;
  await tx.$executeRaw`CREATE UNIQUE INDEX ON ssa_invoice_projection(document_id,invoice_number,series)`;
  await tx.$executeRaw`DELETE FROM logistics_document_invoices i USING ssa_affected a WHERE i.document_id=a.id
    AND NOT EXISTS(SELECT 1 FROM ssa_invoice_projection p WHERE (p.document_id,p.invoice_number,p.series)=(i.document_id,i.invoice_number,i.series))`;
  await tx.$executeRaw`INSERT INTO logistics_document_invoices SELECT * FROM ssa_invoice_projection ON CONFLICT DO NOTHING`;
}
export async function publishImport(actor: Actor, id: string, automated = false) {
  const result=await transaction(async (tx) => {
    await lockBranch(tx, actor.branchId);
    const [batch] = await tx.$queryRaw<
      Batch[]
    >`SELECT * FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND id=${id}::uuid FOR UPDATE`;
    if (!batch) throw new NotFoundException('Lote não encontrado.');
    if (batch.status === 'PUBLISHED') return detail(actor.branchId, id, tx);
    if (automated) {
      const [user, branch] = await Promise.all([
        tx.user.findUnique({
          where: { id: batch.actor_id },
          include: { branches: { where: { branchId: batch.branch_id } } },
        }),
        tx.branch.findUnique({ where: { id: batch.branch_id } }),
      ]);
      if (!user?.active || user.mustChangePassword || !branch?.active || branch.code !== 'SSA' ||
          (user.role !== 'SUPERADMIN' && user.branchId !== branch.id && !user.branches.length) ||
          !can(user, 'operational') || !can(user, 'operational', 'import'))
        throw new ForbiddenException('A permissão de publicação do lote foi revogada.');
    }
    ensure(batch.status === 'PREVIEW' && batch.stats.valid > 0, 'Aguarde uma prévia válida.');
    ensure(batch.mode!=='full'||batch.stats?.fullCoverageConfirmed===true,'Confirme a cobertura completa antes de publicar esta base.');
    const [latestOperational]=await tx.$queryRaw<{reference_at:Date|null}[]>`SELECT max(reference_at) reference_at FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' AND mode<>'historical'`;
    if(latestOperational?.reference_at && batch.mode==='incremental' && batch.reference_source!=='declared' && batch.reference_at<latestOperational.reference_at){
      batch.mode='historical';
      await tx.$executeRaw`UPDATE data_import_batches SET mode='historical' WHERE id=${id}::uuid`;
    }
    if(latestOperational?.reference_at){
      ensure(batch.mode==='historical'?batch.reference_at<latestOperational.reference_at:batch.reference_at>=latestOperational.reference_at,
        batch.mode==='historical'?'Referência histórica posterior à base operacional.':'Referência anterior à base atual. Importe como histórico.');
    }
    const [hasHistory]=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(
      SELECT FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED') present`;
    const append=!hasHistory.present||batch.mode!=='historical'&&!!latestOperational?.reference_at&&batch.reference_at>latestOperational.reference_at;
    await detectConflicts(tx, id, actor.branchId);
    const [error] = await tx.$queryRaw<
      any[]
    >`SELECT count(*)::int n,count(DISTINCT row_no) FILTER(WHERE kind IN ('IDENTITY','DUPLICATE_CONFLICT'))::int conflicts FROM data_import_errors WHERE batch_id=${id}::uuid`;
    if (error.n) {
      await tx.$executeRaw`UPDATE data_import_batches SET stats=jsonb_set(stats,'{conflicts}',to_jsonb(${error.conflicts}::integer)) WHERE id=${id}::uuid`;
      return detail(actor.branchId, id, tx);
    }
    await tx.$executeRaw`CREATE TEMP TABLE ssa_affected(id uuid PRIMARY KEY) ON COMMIT DROP`;
    const counts=await changeCounts(tx,id,batch.reference_at);
    await tx.$executeRaw`INSERT INTO logistics_documents(branch_id,composite_key,access_key,data,reference_at)
 SELECT ${actor.branchId}::uuid,composite_key,access_key,data,${batch.reference_at} FROM data_import_staging WHERE batch_id=${id}::uuid AND document_id IS NULL`;
    await tx.$executeRaw`INSERT INTO logistics_document_identities(branch_id,composite_key,document_id)
 SELECT ${actor.branchId}::uuid,s.composite_key,coalesce(s.document_id,d.id) FROM data_import_staging s
 LEFT JOIN logistics_documents d ON d.branch_id=${actor.branchId}::uuid AND d.composite_key=s.composite_key WHERE s.batch_id=${id}::uuid ON CONFLICT DO NOTHING`;
    await detectConflicts(tx,id,actor.branchId);
    await tx.$executeRaw`UPDATE logistics_documents d SET access_key=s.access_key FROM data_import_staging s WHERE s.batch_id=${id}::uuid AND s.document_id=d.id AND d.access_key IS NULL AND s.access_key IS NOT NULL`;
    await tx.$executeRaw`CREATE TEMP TABLE ssa_incoming ON COMMIT DROP AS
      SELECT s.document_id,s.composite_key,s.access_key,
        state.payload state_payload,source.payload source_payload,ssa_digest(state.payload) state_digest,ssa_digest(source.payload) source_digest
      FROM data_import_staging s JOIN logistics_documents d ON d.id=s.document_id
      CROSS JOIN LATERAL (SELECT ${sourcePatch} value) patch
      CROSS JOIN LATERAL (SELECT jsonb_build_object(
        'data',CASE WHEN ${append} AND d.active AND coalesce(cardinality(s.source_fields),0)<${columns.length} THEN d.data||patch.value ELSE s.data END,
        'extra',CASE WHEN ${append} AND d.active THEN d.extra||s.source_extra ELSE s.source_extra END
      ) payload) state
      CROSS JOIN LATERAL (SELECT jsonb_build_object('data',patch.value,'extra',s.source_extra) payload) source
      WHERE s.batch_id=${id}::uuid`;
    await tx.$executeRaw`INSERT INTO ssa_content(digest,payload)
      SELECT v.digest,v.payload FROM (
       SELECT state_digest digest,state_payload payload FROM ssa_incoming
       UNION ALL SELECT source_digest,source_payload FROM ssa_incoming WHERE source_digest<>state_digest
      ) v
      LEFT JOIN ssa_content known ON known.digest=v.digest WHERE known.digest IS NULL ORDER BY v.digest ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`INSERT INTO logistics_document_observations(document_id,batch_id,reference_at,state_digest,source_digest,composite_key,access_key)
      SELECT document_id,${id}::uuid,${batch.reference_at},state_digest,source_digest,composite_key,access_key FROM ssa_incoming`;
    await tx.$executeRaw`INSERT INTO ssa_affected SELECT document_id FROM ssa_incoming`;
    if (batch.mode === 'full')
      await tx.$executeRaw`INSERT INTO ssa_affected SELECT id FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid ON CONFLICT DO NOTHING`;
    const stats = { ...batch.stats, ...counts, conflicts: error.conflicts };
    delete stats.publishError;
    await tx.$executeRaw`UPDATE data_import_batches SET status='PUBLISHED',published_at=clock_timestamp(),updated_at=now(),
     retained_until=NULL,stats=${JSON.stringify(stats)}::jsonb WHERE id=${id}::uuid`;
    await projected(tx, actor.branchId,append?id:undefined);
    if(batch.mode!=='historical')await reconcileBennerUnloading(tx,actor.branchId,id,batch.reference_at);
    await audit(tx, actor, 'PUBLISH', 'operational', id, {
      stats,
      mode: batch.mode,
      reference: batch.reference_at,
    });
    await tx.$executeRaw`DELETE FROM data_import_staging WHERE batch_id=${id}::uuid AND row_no>(SELECT max(row_no) FROM
 (SELECT row_no FROM data_import_staging WHERE batch_id=${id}::uuid ORDER BY row_no LIMIT 8) sample)`;
    return detail(actor.branchId, id, tx);
  }, 300000);
  if(result.status==='PUBLISHED') await rm(path.join(uploadDirectory,id),{force:true}).catch(()=>console.warn('Limpeza da cópia temporária será repetida pelo worker.'));
  return result;
}
export async function restoreImport(actor: Actor, id: string, reason: string) {
  return transaction(async (tx) => {
    await lockBranch(tx, actor.branchId);
    const [last] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT id FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' ORDER BY published_at DESC LIMIT 1`;
    ensure(last?.id === id, 'Só é possível reverter o lote publicado mais recentemente.');
    await tx.$executeRaw`CREATE TEMP TABLE ssa_affected(id uuid PRIMARY KEY) ON COMMIT DROP`;
    await tx.$executeRaw`INSERT INTO ssa_affected SELECT document_id FROM logistics_document_versions WHERE batch_id=${id}::uuid`;
    await tx.$executeRaw`UPDATE data_import_batches SET status='REVERTED',updated_at=now() WHERE id=${id}::uuid`;
    await projected(tx, actor.branchId);
    await audit(tx, actor, 'RESTORE', 'operational', id, undefined, undefined, reason);
    return detail(actor.branchId, id, tx);
  }, 300000);
}
