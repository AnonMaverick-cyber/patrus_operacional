-- Benner exports a branch as either its code or "Name - CODE".
-- Only an exact three-letter standalone code or terminal code is accepted.
-- This does not create portal branches or grant access to other branches.
CREATE FUNCTION ssa_benner_origin_code(label text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT CASE WHEN btrim(label) ~ '^[A-Za-z]{3}$' THEN upper(btrim(label))
 ELSE substring(upper(btrim(label)) FROM '^.+ - ([A-Z]{3})$') END
$$;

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
     AND (upper(btrim(data->>'C'))=upper(btrim(r.payload->>'origin_branch')) OR ssa_benner_origin_code(data->>'C')=ssa_benner_origin_code(r.payload->>'origin_branch') OR EXISTS (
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

