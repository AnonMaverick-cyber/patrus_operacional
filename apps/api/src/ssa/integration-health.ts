import {db} from '../db';
import {Actor,authorize} from '../access';
import {ForbiddenException} from '@nestjs/common';
import {integrationStatus} from './integrations';
import {readSettings} from './settings';
import {readdir,stat} from 'node:fs/promises';
import path from 'node:path';
import {processingState,uploadDirectory} from './import-service';
import {paging} from './deadlines';

export async function reconciliationQueue(actor:Actor,q:unknown){
 const {page,pageSize}=paging(q);
 const [items,[count]]=await Promise.all([
  db.$queryRaw<any[]>`SELECT id,document,trip,reference_at,reason FROM ssa_reconciliation_queue WHERE branch_id=${actor.branchId}::uuid
    ORDER BY reference_at,id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,
  db.$queryRaw<{total:number}[]>`SELECT count(*)::int total FROM ssa_reconciliation_queue WHERE branch_id=${actor.branchId}::uuid`,
 ]);
 return {items,total:count.total,page,pageSize};
}

async function cachedFiles(){
 const files=await readdir(uploadDirectory,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
 let bytes=0,count=0;
 for(const file of files){
  if(!file.isFile())continue;
  const info=await stat(path.join(uploadDirectory,file.name)).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(info){bytes+=info.size;count++;}
 }
 return {count,bytes};
}

export async function integrationHealth(actor:Actor){
 authorize(actor,'operational');
 if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Diagnóstico restrito à administração.');
 const now=new Date();
 const [apisul,settings,imports,[queue],[database],jobs,[counts],files]=await Promise.all([
  integrationStatus(actor),readSettings(actor.branchId),
  db.$queryRaw<any[]>`SELECT id,filename,status,reference_at AS "referenceAt",published_at AS "publishedAt",created_at AS "createdAt",stats FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid ORDER BY created_at DESC LIMIT 20`,
  db.$queryRaw<any[]>`SELECT count(*) FILTER(WHERE state='QUEUED')::int queued,
    count(*) FILTER(WHERE state='ACTIVE')::int processing,
    count(*) FILTER(WHERE state='RECOVERING')::int recovering,
    count(*) FILTER(WHERE status='FAILED')::int failed,
    count(*) FILTER(WHERE status='PREVIEW')::int preview
    FROM (SELECT status,${processingState} state FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid) batches`,
  db.$queryRaw<any[]>`SELECT pg_database_size(current_database())::text bytes,now() AS "checkedAt"`,
  db.jobRun.findMany({where:{kind:{in:['BACKUP','RESTORE_TEST']}},orderBy:{startedAt:'desc'},take:20,select:{kind:true,status:true,startedAt:true,finishedAt:true}}),
  db.$queryRaw<any[]>`SELECT
    (SELECT count(*)::int FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND active) documents,
    (SELECT count(DISTINCT nullif(trim(data->>'BB'),''))::int FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND active) trips,
    (SELECT count(*)::int FROM logistics_document_observations o JOIN data_import_batches b ON b.id=o.batch_id WHERE b.branch_id=${actor.branchId}::uuid AND b.status='PUBLISHED') observations,
    (SELECT count(*)::int FROM ssa_tracking_events WHERE branch_id=${actor.branchId}::uuid AND observed_at IS NOT NULL) gps,
    (SELECT count(*)::int FROM ssa_reconciliation_queue WHERE branch_id=${actor.branchId}::uuid) reconcile,
    (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='active' AND query_start<now()-interval '2 seconds') AS "slowActive"`,
  cachedFiles(),
 ]);
 const [published]=await db.$queryRaw<any[]>`SELECT reference_at AS "referenceAt",published_at AS "publishedAt",stats FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' AND mode<>'historical' ORDER BY reference_at DESC,published_at DESC LIMIT 1`;
 const stale=!published||+now-+new Date(published.referenceAt)>settings.staleMinutes*60000;
 const limit=Number(process.env.SSA_DB_LIMIT_MB||0)*1024**2;
 const alerts=[
  ...(limit>0&&Number(database.bytes)>limit*.8?['Banco acima de 80% do limite configurado.']:[]),
  ...(queue.failed?['Há importações com falha. Revise os detalhes na Central de importações.']:[]),
  ...(queue.recovering?['Há importações aguardando retomada do processamento.']:[]),
  ...(stale?['A referência Benner está ausente ou desatualizada.']:[]),
  ...(apisul.state==='failed'?['Apisul indisponível. A última captura válida foi preservada.']:[]),
  ...(jobs[0]?.status==='FAILED'?['A última execução de backup ou verificação falhou. Consulte Configurações.']:[]),
 ];
 return {checkedAt:now,apisul,benner:{state:!published?'unavailable':stale?'stale':'healthy',last:published||null,runs:imports,queue,automation:{enabled:false,state:'not_configured',message:'Importação manual disponível. Conector automático depende de fonte autorizada pela TI.'}},database:{state:'healthy',bytes:database.bytes,checkedAt:database.checkedAt,counts,files,limit},alerts,backup:{last:jobs.find(j=>j.kind==='BACKUP'&&j.status==='SUCCESS')||null,lastVerification:jobs.find(j=>j.kind==='RESTORE_TEST'&&j.status==='SUCCESS')||null,jobs,scope:'Execuções registradas pelo agendador do portal. Backups externos ou executados por linha de comando não são presumidos.'}};
}
