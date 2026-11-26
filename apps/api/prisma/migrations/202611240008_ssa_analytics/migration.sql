CREATE TABLE ssa_daily_snapshots (
  branch_id uuid NOT NULL REFERENCES branches,
  day date NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload jsonb NOT NULL,
  PRIMARY KEY(branch_id,day)
);

-- Join local operations through their confirmed manifest. A tractor or a branch
-- label on its own does not establish the physical presence of a document.
CREATE VIEW ssa_document_facts AS
SELECT d.id,d.branch_id,d.reference_at,d.updated_at,d.missing,d.version,d.data,
  d.data->>'E' AS number,d.data->>'F' AS series,d.data->>'G' AS type,d.data->>'AD' AS status,
  d.data->>'AE' AS branch, trim(d.data->>'BB') AS trip,
  nullif(coalesce(nullif(d.data->>'X',''),d.data->>'W'),'') AS due,
  coalesce((d.data->>'AI')::integer,0) AS volumes, coalesce((d.data->>'AG')::numeric,0) AS weight,
  nullif(d.data->>'AL','') AS occurrence,nullif(d.data->>'Y','') IS NOT NULL AS delivered,
  concat_ws(' ',d.data->>'AL',d.data->>'AD',d.data->>'BJ',d.data->>'AP',d.data->>'BI') ~* 'agend|entrega programada' AS scheduling,
  y.status AS stage, y.arrived_at, p.priority AS override_priority,p.note AS override_reason,
  t.status AS treatment,t.assignee_id, a.scheduled,
  CASE WHEN y.status IN ('arrived','assigned','positioned') THEN 'No pátio'
       WHEN y.status IN ('unloading','paused') THEN 'Em descarregamento'
       WHEN y.status IN ('finished','checking') THEN 'Aguardando conferência'
       WHEN y.status='released' AND NOT EXISTS (
         SELECT 1 FROM ssa_discrepancies x WHERE x.branch_id=y.branch_id AND x.trip=y.trip
       ) THEN 'Conferida na liberação'
       ELSE 'Presença física sem confirmação' END AS physical
FROM logistics_documents d
LEFT JOIN LATERAL (SELECT u.* FROM ssa_manifest m JOIN ssa_unloading u USING(branch_id,trip)
 WHERE m.document_id=d.id ORDER BY u.arrived_at DESC LIMIT 1) y ON true
LEFT JOIN LATERAL (SELECT priority,note FROM ssa_priority_overrides p WHERE p.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1) p ON true
LEFT JOIN LATERAL (SELECT status,assignee_id FROM ssa_treatments t WHERE t.document_id=d.id ORDER BY created_at DESC,id DESC LIMIT 1) t ON true
LEFT JOIN LATERAL (SELECT min(a.window_start) AS scheduled FROM ssa_appointments a JOIN ssa_appointment_documents ad ON ad.appointment_id=a.id WHERE ad.document_id=d.id AND a.status='confirmed') a ON true
WHERE d.active;

