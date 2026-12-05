-- Align installations started during development with the current operational views.
-- Retire the customer-facing occurrence as an operational finding.
UPDATE ssa_unshipped_rows SET rules=array_remove(rules,'AUD001') WHERE 'AUD001'=ANY(rules);

ALTER TABLE ssa_unshipped_actions ADD COLUMN IF NOT EXISTS context jsonb NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS logistics_unshipped_identity ON logistics_documents(branch_id,(btrim(data->>'E')),(btrim(data->>'F')));

CREATE INDEX IF NOT EXISTS ssa_content_unshipped_identity ON ssa_content
 ((btrim(payload->'data'->>'E')),(btrim(payload->'data'->>'F'))) WHERE payload ? 'data';
CREATE INDEX IF NOT EXISTS ssa_unshipped_history_digest ON logistics_document_observations(state_digest);

CREATE OR REPLACE VIEW ssa_unshipped_matches AS
SELECT r.run_id,r.line,c.id AS operational_id,c.matches,c.historical,c.data,c.reference_at
FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON b.id=r.run_id
CROSS JOIN LATERAL (
 SELECT count(*)::int AS matches,CASE WHEN count(*)=1 THEN min(id::text)::uuid END AS id,
   bool_or(historical) AS historical,CASE WHEN count(*)=1 THEN (array_agg(data))[1] END AS data,
   CASE WHEN count(*)=1 THEN max(reference_at) END AS reference_at
 FROM (
   SELECT DISTINCT ON (id) id,data,reference_at,historical FROM (
     SELECT d.id,d.data,d.reference_at,(d.missing OR d.historical_only OR NOT d.active) AS historical,0 AS rank
     FROM logistics_documents d WHERE d.branch_id=b.branch_id
       AND btrim(d.data->>'E')=btrim(r.payload->>'document_number') AND btrim(d.data->>'F')=btrim(r.payload->>'document_series')
     UNION ALL
     SELECT v.document_id,s.payload->'data',v.reference_at,true,1 FROM ssa_content s
     JOIN logistics_document_observations v ON v.state_digest=s.digest
     JOIN data_import_batches batch ON batch.id=v.batch_id AND batch.branch_id=b.branch_id AND batch.status='PUBLISHED'
     WHERE s.payload ? 'data' AND NOT v.missing AND btrim(s.payload->'data'->>'E')=btrim(r.payload->>'document_number')
       AND btrim(s.payload->'data'->>'F')=btrim(r.payload->>'document_series')
   ) candidates
   WHERE regexp_replace(upper(data->>'G'),'[- ]','','g')=regexp_replace(upper(r.payload->>'document_type'),'[- ]','','g')
     AND (upper(btrim(data->>'C'))=upper(btrim(r.payload->>'origin_branch')) OR EXISTS (
       SELECT 1 FROM branches br
       WHERE regexp_replace(upper(translate(btrim(r.payload->>'origin_branch'),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g') IN
         (regexp_replace(upper(translate(btrim(br.code),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'),
          regexp_replace(upper(translate(btrim(br.name),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'),
          regexp_replace(upper(translate(btrim(br.name || br.code),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'))
       AND regexp_replace(upper(translate(btrim(data->>'C'),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g') IN
         (regexp_replace(upper(translate(btrim(br.code),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'),
          regexp_replace(upper(translate(btrim(br.name),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'),
          regexp_replace(upper(translate(btrim(br.name || br.code),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC')),'[^A-Z0-9]','','g'))))
   ORDER BY id,rank,reference_at DESC
 ) matched_documents
) c;

-- One last observation per document and declared scope. Manual records survive publication.
CREATE OR REPLACE VIEW ssa_unshipped_cases AS
WITH observations AS (
 SELECT b.branch_id,b.coverage,b.published_at,r.*,
   min(b.published_at) OVER doc AS first_seen,
   row_number() OVER (PARTITION BY b.branch_id,b.coverage,r.document_key ORDER BY b.published_at DESC) AS seq,
   max(b.published_at) OVER (PARTITION BY b.branch_id,b.coverage) AS latest_publication
 FROM ssa_unshipped_runs b JOIN ssa_unshipped_rows r ON r.run_id=b.id
 WHERE b.published_at IS NOT NULL
 WINDOW doc AS (PARTITION BY b.branch_id,b.coverage,r.document_key)
)
SELECT o.branch_id,o.coverage,o.run_id,o.line,o.document_key,o.payload,o.rules,o.first_seen,o.published_at AS last_seen,
 o.published_at=o.latest_publication AS present,
 (SELECT count(*)>1 FROM ssa_unshipped_changes ch JOIN ssa_unshipped_runs b ON b.id=ch.run_id
   WHERE b.branch_id=o.branch_id AND b.coverage=o.coverage AND ch.document_key=o.document_key AND ch.kind='new') AS recurrent,
 a.state,a.assignee,a.note,a.context,a.recorded_at,
 p.state AS physical_state,p.context AS physical,p.assignee AS confirmed_by,p.recorded_at AS confirmed_at,
 m.matches,m.historical,m.data AS operational,m.reference_at
FROM observations o JOIN ssa_unshipped_matches m ON m.run_id=o.run_id AND m.line=o.line

LEFT JOIN LATERAL (
 SELECT a.* FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id
 WHERE b.branch_id=o.branch_id AND b.coverage=o.coverage AND a.document_key=o.document_key AND a.rule='DOCUMENT'
 ORDER BY a.recorded_at DESC,a.id DESC LIMIT 1
) a ON true
LEFT JOIN LATERAL (
 SELECT a.* FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id
 WHERE b.branch_id=o.branch_id AND b.coverage=o.coverage AND a.document_key=o.document_key AND a.rule='DOCUMENT'
 AND a.state IN ('Localizada','Localizada parcialmente','Não localizada') AND a.context ? 'located'
 ORDER BY a.recorded_at DESC,a.id DESC LIMIT 1
) p ON true WHERE o.seq=1;

ALTER TABLE ssa_attachments ADD COLUMN IF NOT EXISTS unshipped_key text,
  DROP CONSTRAINT IF EXISTS ssa_attachments_check,
  ADD CHECK(num_nonnulls(document_id,appointment_id,trip,unshipped_key)=1);
CREATE INDEX IF NOT EXISTS ssa_attachment_unshipped ON ssa_attachments(branch_id,unshipped_key) WHERE unshipped_key IS NOT NULL;
