CREATE OR REPLACE FUNCTION ssa_reconcile_unloading(p_branch uuid, p_batch uuid, p_reference timestamptz)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
CREATE TEMP TABLE ssa_new_unload_members ON COMMIT DROP AS
  WITH candidates AS (
   SELECT DISTINCT trim(d.data->>'BB') trip FROM logistics_documents d
   WHERE d.branch_id=p_branch AND d.active AND NOT d.missing AND NOT d.historical_only
    AND ssa_search_text(trim(d.data->>'AD')) IN ('em transferencia','aguardando descarregamento')
  ), members AS (
   SELECT c.trip,d.id,(d.data->>'AI')::int volumes,d.data->>'BC' tractor,d.data->>'BG' trailer,d.data->>'BH' trailer2,
     ((ssa_search_text(trim(d.data->>'AD'))='em transferencia'
         AND upper(trim(d.data->>'BF')) ~ 'SSA$'
         AND ssa_search_text(trim(d.data->>'U')) ~ '(^ssa$|salvador|[-–—] *ssa$)')
       OR (ssa_search_text(trim(d.data->>'AD'))='aguardando descarregamento'
         AND ssa_search_text(trim(d.data->>'AE')) ~ '(^ssa$|^(filial )?salvador( *[-–—] *ssa)?$|[-–—] *ssa$)')) IS TRUE AS waiting
   FROM candidates c JOIN logistics_documents d ON d.branch_id=p_branch AND trim(d.data->>'BB')=c.trip
   WHERE nullif(c.trip,'') IS NOT NULL AND d.active AND NOT d.missing AND NOT d.historical_only AND nullif(d.data->>'Y','') IS NULL
   AND NOT EXISTS(SELECT FROM ssa_unload_baselines b JOIN data_import_batches s ON s.id=b.batch_id AND s.status='PUBLISHED'
     WHERE b.branch_id=d.branch_id AND b.trip=c.trip)
  )
  SELECT * FROM members m WHERE m.trip IN (
    SELECT trip FROM members GROUP BY trip HAVING bool_and(waiting AND volumes IS NOT NULL AND volumes>=0)
      AND sum(volumes)>0 AND count(DISTINCT (tractor,trailer,trailer2))=1
  );
INSERT INTO ssa_unload_baselines(branch_id,trip,batch_id,reference_at,composition)
   SELECT p_branch,trip,p_batch,p_reference,jsonb_build_object('tractor',min(tractor),'trailer',min(trailer),'trailer2',min(trailer2))
   FROM ssa_new_unload_members GROUP BY trip;
INSERT INTO ssa_unload_baseline_documents(branch_id,trip,baseline_id,document_id,volumes)
   SELECT p_branch,trip,p_batch,id,volumes FROM ssa_new_unload_members;
WITH document_evidence AS (
   SELECT m.trip,m.baseline_id,m.volumes,CASE
     WHEN EXISTS (
       SELECT FROM logistics_document_versions v JOIN data_import_batches published ON published.id=v.batch_id
       WHERE v.document_id=m.document_id AND v.reference_at>b.reference_at AND v.reference_at<=p_reference
         AND published.status='PUBLISHED' AND published.mode<>'historical' AND NOT v.missing
         AND (v.data->>'AI')::int=m.volumes
         AND ssa_search_text(trim(v.data->>'AE')) ~ '^(ssa|(filial )?salvador( *[-–—] *ssa)?)$'
         AND ssa_search_text(trim(v.data->>'AD')) IN (
           'aguardando conferencia','em conferencia','aguardando distribuicao','aguardando distribuicao agendada',
           'em distribuicao','distribuido','aguardando redistribuicao','aguardando redistribuicao agendada','em transito','aguardando agendamento','pendente','entregue'
         )
     ) THEN 'conciliated'
     WHEN NOT d.active OR d.missing OR d.historical_only THEN 'unknown'
     WHEN nullif(trim(d.data->>'BB'),'') IS NOT NULL AND trim(d.data->>'BB')<>m.trip THEN 'transferred'
     WHEN (d.data->>'AI')::int IS DISTINCT FROM m.volumes OR nullif(trim(d.data->>'BB'),'') IS NULL THEN 'discrepancy'
     WHEN nullif(d.data->>'Y','') IS NOT NULL THEN 'unknown'
     ELSE 'remaining' END state
   FROM ssa_unload_baseline_documents m
   JOIN ssa_unload_baselines b ON (b.branch_id,b.trip,b.batch_id)=(m.branch_id,m.trip,m.baseline_id)
   JOIN data_import_batches base ON base.id=b.batch_id AND base.status='PUBLISHED'
   JOIN logistics_documents d ON d.id=m.document_id WHERE m.branch_id=p_branch
 ), numbers AS (
   SELECT trip,baseline_id,sum(volumes) initial,
     coalesce(sum(volumes) FILTER(WHERE state='conciliated'),0) conciliated,
     coalesce(sum(volumes) FILTER(WHERE state<>'conciliated'),0) remaining,
     coalesce(sum(volumes) FILTER(WHERE state='transferred'),0) transferred,
     coalesce(sum(volumes) FILTER(WHERE state IN ('unknown','discrepancy')),0) unknown,
     count(*) FILTER(WHERE state='discrepancy')::int discrepancies
   FROM document_evidence GROUP BY trip,baseline_id
 )
 INSERT INTO ssa_unload_progress(branch_id,trip,baseline_id,batch_id,reference_at,initial,conciliated,remaining,transferred,unknown,discrepancies)
 SELECT p_branch,n.trip,n.baseline_id,p_batch,p_reference,n.initial,n.conciliated,n.remaining,n.transferred,n.unknown,n.discrepancies
 FROM numbers n LEFT JOIN ssa_unload_progress_current p ON p.branch_id=p_branch AND p.trip=n.trip AND p.baseline_id=n.baseline_id
 WHERE (p.initial,p.conciliated,p.remaining,p.transferred,p.unknown,p.discrepancies)
  IS DISTINCT FROM (n.initial,n.conciliated,n.remaining,n.transferred,n.unknown,n.discrepancies)
 ON CONFLICT (branch_id,trip,baseline_id,batch_id) DO UPDATE SET
   initial=excluded.initial, conciliated=excluded.conciliated, remaining=excluded.remaining,
   transferred=excluded.transferred, unknown=excluded.unknown, discrepancies=excluded.discrepancies;
 DROP TABLE pg_temp.ssa_new_unload_members;
END;
$$;

-- Refresh current cards from published database records, including branches with no new upload.
SELECT ssa_reconcile_unloading(latest.branch_id,latest.id,latest.reference_at)
FROM (SELECT DISTINCT ON (branch_id) branch_id,id,reference_at FROM data_import_batches
      WHERE status='PUBLISHED' AND mode<>'historical'
      ORDER BY branch_id,reference_at DESC,published_at DESC,id DESC) latest;
