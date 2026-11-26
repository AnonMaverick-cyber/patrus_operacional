import type {Tx} from '../db';

/** Read-only evidence about cargo. The local manifest and confirmed physical
 * counts remain independent of this projection. */
export async function reconcileBennerUnloading(tx:Tx,branch:string,batch:string,reference:Date){
 await tx.$executeRaw`CREATE TEMP TABLE ssa_new_unload_members ON COMMIT DROP AS
  WITH candidates AS (
   SELECT DISTINCT trim(d.data->>'BB') trip FROM ssa_affected a JOIN logistics_documents d ON d.id=a.id
   WHERE d.reference_at=${reference} AND d.active AND NOT d.missing AND NOT d.historical_only
    AND d.data->>'AD'='Aguardando Descarregamento'
  ), members AS (
   SELECT c.trip,d.id,(d.data->>'AI')::int volumes,d.data->>'BC' tractor,d.data->>'BG' trailer,d.data->>'BH' trailer2,
     (d.data->>'AD'='Aguardando Descarregamento' AND ssa_search_text(trim(d.data->>'AE')) ~ '(^ssa$|^(filial )?salvador( *[-–—] *ssa)?$|[-–—] *ssa$)') IS TRUE AS waiting
   FROM candidates c JOIN logistics_documents d ON d.branch_id=${branch}::uuid AND trim(d.data->>'BB')=c.trip
   WHERE nullif(c.trip,'') IS NOT NULL AND d.active AND NOT d.missing AND NOT d.historical_only AND nullif(d.data->>'Y','') IS NULL
   AND NOT EXISTS(SELECT FROM ssa_unload_baselines b JOIN data_import_batches s ON s.id=b.batch_id AND s.status='PUBLISHED'
     WHERE b.branch_id=d.branch_id AND b.trip=c.trip)
  )
  SELECT * FROM members m WHERE m.trip IN (
    SELECT trip FROM members GROUP BY trip HAVING bool_and(waiting AND volumes IS NOT NULL AND volumes>=0)
      AND sum(volumes)>0 AND count(DISTINCT (tractor,trailer,trailer2))=1
  )`;
 await tx.$executeRaw`INSERT INTO ssa_unload_baselines(branch_id,trip,batch_id,reference_at,composition)
   SELECT ${branch}::uuid,trip,${batch}::uuid,${reference},jsonb_build_object('tractor',min(tractor),'trailer',min(trailer),'trailer2',min(trailer2))
   FROM ssa_new_unload_members GROUP BY trip`;
 await tx.$executeRaw`INSERT INTO ssa_unload_baseline_documents(branch_id,trip,baseline_id,document_id,volumes)
   SELECT ${branch}::uuid,trip,${batch}::uuid,id,volumes FROM ssa_new_unload_members`;
 await tx.$executeRaw`WITH document_evidence AS (
   SELECT m.trip,m.baseline_id,m.volumes,CASE
     WHEN NOT d.active OR d.missing OR d.historical_only THEN 'unknown'
     WHEN d.reference_at>b.reference_at AND nullif(trim(d.data->>'BB'),'') IS NOT NULL AND trim(d.data->>'BB')<>m.trip THEN 'transferred'
     WHEN (d.data->>'AI')::int IS DISTINCT FROM m.volumes OR nullif(trim(d.data->>'BB'),'') IS NULL THEN 'discrepancy'
     WHEN d.reference_at>b.reference_at AND ssa_search_text(trim(d.data->>'AE')) ~ '(^ssa$|^(filial )?salvador( *[-–—] *ssa)?$|[-–—] *ssa$)'
       AND ssa_search_text(trim(d.data->>'AD')) IN ('aguardando conferencia','em conferencia') THEN 'conciliated'
     WHEN nullif(d.data->>'Y','') IS NOT NULL THEN 'unknown'
     ELSE 'remaining' END state
   FROM ssa_unload_baseline_documents m
   JOIN ssa_unload_baselines b ON (b.branch_id,b.trip,b.batch_id)=(m.branch_id,m.trip,m.baseline_id)
   JOIN data_import_batches base ON base.id=b.batch_id AND base.status='PUBLISHED'
   JOIN logistics_documents d ON d.id=m.document_id WHERE m.branch_id=${branch}::uuid
 ), numbers AS (
   SELECT trip,baseline_id,sum(volumes) initial,
     coalesce(sum(volumes) FILTER(WHERE state='conciliated'),0) conciliated,
     coalesce(sum(volumes) FILTER(WHERE state='remaining'),0) remaining,
     coalesce(sum(volumes) FILTER(WHERE state='transferred'),0) transferred,
     coalesce(sum(volumes) FILTER(WHERE state IN ('unknown','discrepancy')),0) unknown,
     count(*) FILTER(WHERE state='discrepancy')::int discrepancies
   FROM document_evidence GROUP BY trip,baseline_id
 )
 INSERT INTO ssa_unload_progress(branch_id,trip,baseline_id,batch_id,reference_at,initial,conciliated,remaining,transferred,unknown,discrepancies)
 SELECT ${branch}::uuid,n.trip,n.baseline_id,${batch}::uuid,${reference},n.initial,n.conciliated,n.remaining,n.transferred,n.unknown,n.discrepancies
 FROM numbers n LEFT JOIN ssa_unload_progress_current p ON p.branch_id=${branch}::uuid AND p.trip=n.trip AND p.baseline_id=n.baseline_id
 WHERE (p.initial,p.conciliated,p.remaining,p.transferred,p.unknown,p.discrepancies)
  IS DISTINCT FROM (n.initial,n.conciliated,n.remaining,n.transferred,n.unknown,n.discrepancies)`;
}
