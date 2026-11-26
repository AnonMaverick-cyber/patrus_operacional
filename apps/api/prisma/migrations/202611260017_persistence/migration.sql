BEGIN;

CREATE TABLE ssa_content (
  digest bytea PRIMARY KEY,
  payload jsonb NOT NULL,
  CHECK (octet_length(digest)=32)
);

CREATE FUNCTION ssa_digest(value jsonb) RETURNS bytea
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT sha256(convert_to(value::text,'UTF8')) $$;

INSERT INTO ssa_content(digest,payload)
SELECT ssa_digest(payload),payload
FROM (
  SELECT jsonb_build_object('data',data,'extra',extra) payload FROM logistics_document_versions
  UNION ALL
  SELECT jsonb_build_object('data',coalesce(source_data,data),'extra',source_extra) FROM logistics_document_versions
  UNION ALL
  SELECT CASE WHEN kind='documents' THEN data-'days'-'bucket'-'referenceAt' ELSE data END FROM ssa_snapshot_records
) existing
ON CONFLICT DO NOTHING;

ALTER TABLE logistics_document_versions RENAME TO logistics_document_observations;
ALTER TABLE logistics_document_observations ADD COLUMN state_digest bytea REFERENCES ssa_content,
  ADD COLUMN source_digest bytea REFERENCES ssa_content;
UPDATE logistics_document_observations SET
  state_digest=ssa_digest(jsonb_build_object('data',data,'extra',extra)),
  source_digest=CASE WHEN missing THEN NULL ELSE ssa_digest(jsonb_build_object('data',coalesce(source_data,data),'extra',source_extra)) END;
ALTER TABLE logistics_document_observations ALTER COLUMN state_digest SET NOT NULL,
  DROP COLUMN data,DROP COLUMN extra,DROP COLUMN source_data,DROP COLUMN source_extra;

CREATE VIEW logistics_document_versions AS
SELECT o.document_id,o.batch_id,o.reference_at,o.received_at,state.payload->'data' AS data,
  o.composite_key,o.access_key,o.missing,source.payload->'data' AS source_data,
  coalesce(source.payload->'extra','{}') AS source_extra,state.payload->'extra' AS extra
FROM logistics_document_observations o JOIN ssa_content state ON state.digest=o.state_digest
LEFT JOIN ssa_content source ON source.digest=o.source_digest;

ALTER TABLE ssa_snapshot_records RENAME TO ssa_snapshot_members;
DROP INDEX ssa_snapshot_bucket;
ALTER TABLE ssa_snapshot_members ADD COLUMN digest bytea REFERENCES ssa_content,
  ADD COLUMN days integer, ADD COLUMN bucket text,ADD COLUMN reference_at text;
UPDATE ssa_snapshot_members
SET digest=ssa_digest(CASE WHEN kind='documents' THEN data-'days'-'bucket'-'referenceAt' ELSE data END),
  days=CASE WHEN kind='documents' THEN (data->>'days')::int END,
  bucket=CASE WHEN kind='documents' THEN data->>'bucket' END,
  reference_at=CASE WHEN kind='documents' THEN data->>'referenceAt' END;
ALTER TABLE ssa_snapshot_members ALTER COLUMN digest SET NOT NULL,DROP COLUMN data;
CREATE INDEX ssa_snapshot_members_bucket ON ssa_snapshot_members(branch_id,day,bucket) WHERE kind='documents';
CREATE VIEW ssa_snapshot_records AS
SELECT m.branch_id,m.day,m.kind,m.record_id,
 p.payload||CASE WHEN kind='documents' THEN jsonb_build_object('days',days,'bucket',bucket,'referenceAt',reference_at) ELSE '{}' END AS data
FROM ssa_snapshot_members m JOIN ssa_content p ON p.digest=m.digest;

ALTER TABLE data_import_batches
  ADD COLUMN file_bytes bigint CHECK (file_bytes>=0),
  ADD COLUMN retained_until timestamptz,
  ADD COLUMN source text NOT NULL DEFAULT 'FILE',
  ADD COLUMN coverage_from date,ADD COLUMN coverage_to date,
  ADD CHECK ((coverage_from IS NULL AND coverage_to IS NULL) OR
    (mode='full' AND coverage_from IS NOT NULL AND coverage_to IS NOT NULL AND coverage_from<=coverage_to));
CREATE INDEX ssa_file_digest ON data_import_batches(branch_id,file_hash,created_at DESC);
CREATE INDEX ssa_import_coverage ON data_import_batches(branch_id,reference_at) WHERE status='PUBLISHED' AND mode='full';

CREATE TABLE logistics_document_invoices (
  document_id uuid NOT NULL REFERENCES logistics_documents ON DELETE CASCADE,
  invoice_number text NOT NULL CHECK(invoice_number<>''),
  series text NOT NULL DEFAULT '',
  PRIMARY KEY(document_id,invoice_number,series)
);
CREATE INDEX ssa_invoice_number ON logistics_document_invoices(invoice_number,document_id);

CREATE FUNCTION ssa_invoice_links(value jsonb, detail jsonb)
RETURNS TABLE(invoice_number text,series text) LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
 SELECT DISTINCT number,series FROM (
  SELECT trim(x->'data'->>'AJ') number,coalesce(x->'extra'->'SERIE NF'->>'value','') series
  FROM jsonb_array_elements(coalesce(detail->'invoiceLines'->'value','[]')) x
  WHERE nullif(value->>'AJ','') IS NOT NULL AND trim(x->'data'->>'AJ')=ANY(regexp_split_to_array(value->>'AJ','\s*,\s*'))
  UNION ALL
  SELECT trim(number),coalesce(detail->'SERIE NF'->>'value','')
  FROM regexp_split_to_table(value->>'AJ','\s*,\s*') number
  WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(coalesce(detail->'invoiceLines'->'value','[]')) x WHERE trim(x->'data'->>'AJ')=trim(number))
 ) invoices WHERE number<>''
$$;
INSERT INTO logistics_document_invoices
SELECT d.id,n.invoice_number,n.series FROM logistics_documents d CROSS JOIN LATERAL ssa_invoice_links(d.data,d.extra) n WHERE d.active;

CREATE FUNCTION ssa_search_text(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT lower(translate(value,
   'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
   'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn'))
$$;
CREATE FUNCTION ssa_search_plate(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
 SELECT upper(regexp_replace(value,'[^a-zA-Z0-9]','','g'))
$$;
CREATE INDEX ssa_trip_normalized ON logistics_documents(branch_id,trim(data->>'BB')) WHERE active;
CREATE INDEX ssa_tractor_normalized ON logistics_documents(branch_id,ssa_search_plate(data->>'BC')) WHERE active;
CREATE INDEX ssa_trailer_normalized ON logistics_documents(branch_id,ssa_search_plate(data->>'BG')) WHERE active;
CREATE INDEX ssa_trailer2_normalized ON logistics_documents(branch_id,ssa_search_plate(data->>'BH')) WHERE active;

CREATE TABLE ssa_tracking_current_detail (
  branch_id uuid NOT NULL REFERENCES branches,
  trip text NOT NULL,
  run_id uuid NOT NULL REFERENCES apisul_tracking_history,
  extra jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY(branch_id,trip)
);
INSERT INTO ssa_tracking_current_detail
SELECT p."branchId",p.trip,p."runId",coalesce(e.data->'extra','{}')
FROM apisul_current_tracking p LEFT JOIN LATERAL (
  SELECT data FROM ssa_tracking_events WHERE branch_id=p."branchId" AND tracking_trip=p.trip AND run_id=p."runId" ORDER BY id DESC LIMIT 1
) e ON true;

COMMIT;
