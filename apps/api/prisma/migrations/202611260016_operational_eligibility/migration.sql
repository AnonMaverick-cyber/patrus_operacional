ALTER TABLE logistics_documents
  ADD COLUMN historical_only boolean NOT NULL DEFAULT false;

WITH latest AS (
  SELECT DISTINCT ON (v.document_id) v.document_id,b.mode
  FROM logistics_document_versions v
  JOIN data_import_batches b ON b.id=v.batch_id AND b.status='PUBLISHED'
  ORDER BY v.document_id,v.reference_at DESC,b.published_at DESC
)
UPDATE logistics_documents d SET historical_only=(l.mode='historical')
FROM latest l WHERE l.document_id=d.id;

CREATE OR REPLACE VIEW ssa_document_facts AS
SELECT d.id,d.branch_id,d.reference_at,d.updated_at,d.missing,d.version,d.data,
  d.data->>'E' AS number,d.data->>'F' AS series,d.data->>'G' AS type,d.data->>'AD' AS status,
  d.data->>'AE' AS branch,trim(d.data->>'BB') AS trip,
  nullif(coalesce(nullif(d.data->>'X',''),d.data->>'W'),'') AS due,
  coalesce((d.data->>'AI')::integer,0) AS volumes,coalesce((d.data->>'AG')::numeric,0) AS weight,
  nullif(d.data->>'AL','') AS occurrence,nullif(d.data->>'Y','') IS NOT NULL AS delivered,
  concat_ws(' ',d.data->>'AL',d.data->>'AD',d.data->>'BJ',d.data->>'AP',d.data->>'BI') ~* 'agend|entrega programada' AS scheduling,
  y.status AS stage,y.arrived_at,p.priority AS override_priority,p.note AS override_reason,
  t.status AS treatment,t.assignee_id,a.scheduled,
  CASE WHEN y.status IN ('arrived','assigned','positioned') THEN 'No pátio'
       WHEN y.status IN ('unloading','paused') THEN 'Em descarregamento'
       WHEN y.status IN ('finished','checking') THEN 'Aguardando conferência'
       WHEN y.status='released' AND NOT EXISTS(SELECT 1 FROM ssa_discrepancies x WHERE x.branch_id=y.branch_id AND x.trip=y.trip) THEN 'Conferida na liberação'
       ELSE 'Presença física sem confirmação' END AS physical,
  d.historical_only
FROM logistics_documents d
LEFT JOIN LATERAL(SELECT u.* FROM ssa_manifest m JOIN ssa_unloading u USING(branch_id,trip) WHERE m.document_id=d.id ORDER BY u.arrived_at DESC LIMIT 1)y ON true
LEFT JOIN LATERAL(SELECT priority,note FROM ssa_priority_overrides p WHERE p.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1)p ON true
LEFT JOIN LATERAL(SELECT status,assignee_id FROM ssa_treatments t WHERE t.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1)t ON true
LEFT JOIN LATERAL(SELECT min(a.window_start) AS scheduled FROM ssa_appointments a JOIN ssa_appointment_documents ad ON ad.appointment_id=a.id WHERE ad.document_id=d.id AND a.status='confirmed')a ON true
WHERE d.active;
