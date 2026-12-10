BEGIN;
-- Same format, ASCII weights and check digits as normalizeSchedulingCnpj.
CREATE FUNCTION ssa_scheduling_cnpj(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
  key text := upper(regexp_replace(raw, '^[[:space:] ]+|[[:space:] ]+$', '', 'g') COLLATE "C");
  digits integer;
  total integer;
BEGIN
  IF key !~ '^([0-9A-Z]{12}[0-9]{2}|[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}/[0-9A-Z]{4}-[0-9]{2})$' THEN RETURN NULL; END IF;
  key := translate(key,'./-','');
  IF key ~ '^([0-9])\1{13}$' THEN RETURN NULL; END IF;
  FOR digits IN 12..13 LOOP
    total := 0;
    FOR i IN 1..digits LOOP
      total := total + (ascii(substr(key,i,1))-48)*(2+(digits-i)%8);
    END LOOP;
    IF substr(key,digits+1,1)::integer <> (11-total%11)%11%10 THEN RETURN NULL; END IF;
  END LOOP;
  RETURN key;
END;
$$;

ALTER TABLE logistics_documents ADD COLUMN scheduling_client_id uuid,
  ADD CONSTRAINT scheduling_document_client_fk FOREIGN KEY(branch_id,scheduling_client_id)
    REFERENCES ssa_scheduling_clients(branch_id,id);
CREATE INDEX ssa_scheduling_unlinked_tax ON logistics_documents(branch_id,ssa_scheduling_cnpj(data->>'O'))
  WHERE scheduling_client_id IS NULL;

UPDATE logistics_documents d SET scheduling_client_id=c.id FROM ssa_scheduling_clients c
WHERE c.branch_id=d.branch_id AND c.cnpj_normalized=ssa_scheduling_cnpj(d.data->>'O');

CREATE FUNCTION ssa_scheduling_link_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT id INTO NEW.scheduling_client_id FROM ssa_scheduling_clients
    WHERE branch_id=NEW.branch_id AND cnpj_normalized=ssa_scheduling_cnpj(NEW.data->>'O');
  RETURN NEW;
END;
$$;
CREATE TRIGGER scheduling_identify_document BEFORE INSERT OR UPDATE OF data ON logistics_documents
FOR EACH ROW WHEN (NEW.scheduling_client_id IS NULL) EXECUTE FUNCTION ssa_scheduling_link_document();

CREATE FUNCTION ssa_scheduling_link_client() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE logistics_documents SET scheduling_client_id=NEW.id WHERE branch_id=NEW.branch_id
    AND scheduling_client_id IS NULL AND ssa_scheduling_cnpj(data->>'O')=NEW.cnpj_normalized;
  RETURN NULL;
END;
$$;
CREATE TRIGGER scheduling_identify_existing AFTER INSERT ON ssa_scheduling_clients
FOR EACH ROW EXECUTE FUNCTION ssa_scheduling_link_client();
CREATE TRIGGER scheduling_identify_corrected AFTER UPDATE OF cnpj_normalized ON ssa_scheduling_clients
FOR EACH ROW WHEN (OLD.cnpj_normalized <> NEW.cnpj_normalized) EXECUTE FUNCTION ssa_scheduling_link_client();

CREATE FUNCTION ssa_scheduling_cte_valid(key text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN key ~ '^[0-9]{44}$' AND substr(key,21,2) IN ('57','67') THEN
    right(key,1)::int = (11-(SELECT sum(substr(key,i,1)::int*(2+(43-i)%8)) FROM generate_series(1,43) i)%11)%11%10
    ELSE false END
$$;

CREATE TABLE ssa_scheduling_quality_reviews (
  branch_id uuid NOT NULL REFERENCES branches(id),
  fingerprint text NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL,
  severity text NOT NULL,
  reference text NOT NULL,
  evidence text NOT NULL,
  accepted_fingerprint text,
  previous_client_id uuid,
  selected_client_id uuid,
  actor_id uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  visibility_owner uuid,
  PRIMARY KEY(branch_id,fingerprint),
  FOREIGN KEY(branch_id,previous_client_id) REFERENCES ssa_scheduling_clients(branch_id,id),
  FOREIGN KEY(branch_id,selected_client_id) REFERENCES ssa_scheduling_clients(branch_id,id)
);

CREATE VIEW ssa_scheduling_quality_issues AS
WITH findings AS (
  SELECT d.branch_id,d.id record_id,coalesce(nullif(trim(d.data->>'E'),''),d.composite_key) reference,
    d.scheduling_client_id client_id,c.legal_name client_name,w.owner_id, NULL::uuid visibility_owner,
    issue.kind,issue.severity,issue.evidence,CASE WHEN issue.kind='INVALID_KEY' THEN md5(d.access_key) END detail_key
  FROM logistics_documents d
  LEFT JOIN ssa_scheduling_clients c ON (c.branch_id,c.id)=(d.branch_id,d.scheduling_client_id)
  LEFT JOIN ssa_scheduling_work w ON (w.branch_id,w.document_id)=(d.branch_id,d.id)
  LEFT JOIN ssa_scheduling_rules r ON r.branch_id=d.branch_id AND r.source_user_key=ssa_scheduling_user_key(d.data->>'BL')
  CROSS JOIN LATERAL (SELECT ssa_scheduling_cnpj(d.data->>'O') tax,
    upper(regexp_replace(d.data->>'G','[-[:space:]]','','g')) doc_type,
    nullif(d.data->>'V','') issued,coalesce(nullif(d.data->>'X',''),nullif(d.data->>'W','')) due) k
  CROSS JOIN LATERAL (VALUES
    ('MISSING_TAX','Alta','CNPJ ausente',ssa_scheduling_user_key(d.data->>'O') IS NULL),
    ('INVALID_TAX','Alta',d.data->>'O',k.tax IS NULL AND ssa_scheduling_user_key(d.data->>'O') IS NOT NULL),
    ('UNREGISTERED','Alta',k.tax,k.tax IS NOT NULL AND c.id IS NULL),
    ('CLIENT_CONFLICT','Alta',concat('Origem ',coalesce(d.data->>'O','—'),' · Cadastro ',c.cnpj_display),
      c.id IS NOT NULL AND k.tax IS DISTINCT FROM c.cnpj_normalized),
    ('MISSING_NAME','Média','Razão social do destinatário ausente',ssa_scheduling_user_key(d.data->>'N') IS NULL),
    ('INVALID_KEY','Alta','Chave CT-e ausente ou inválida',k.doc_type='CTE' AND NOT ssa_scheduling_cte_valid(d.access_key)),
    ('UNKNOWN_TYPE','Média',coalesce(d.data->>'G','Tipo ausente'),coalesce(k.doc_type,'') NOT IN ('CTE','RPS')),
    ('SOURCE_USER','Média',coalesce(d.data->>'BL','Usuário ausente'),coalesce(r.classification,'UNCLASSIFIED')='UNCLASSIFIED'),
    ('REFERENCE','Alta','Número e chave ausentes',nullif(trim(d.data->>'E'),'') IS NULL AND nullif(trim(d.access_key),'') IS NULL),
    ('DATE','Média',concat_ws(' -> ',k.issued,k.due),CASE
      WHEN k.issued IS NOT NULL AND NOT pg_input_is_valid(k.issued,'timestamp') THEN true
      WHEN k.due IS NOT NULL AND NOT pg_input_is_valid(k.due,'timestamp') THEN true
      ELSE k.due::timestamp < k.issued::timestamp END)
  ) issue(kind,severity,evidence,present)
  WHERE d.active AND NOT d.historical_only AND NOT d.missing AND issue.present
  UNION ALL
  SELECT b.branch_id,b.id,b.filename||' · Linha '||e.row_no,NULL,NULL,NULL,NULL,
    CASE WHEN e.kind='DUPLICATE_CONFLICT' THEN 'DUPLICATE_DOCUMENT' ELSE 'SOURCE_CONFLICT' END,'Alta',e.reason,NULL
  FROM data_import_errors e JOIN data_import_batches b ON b.id=e.batch_id
  WHERE e.kind IN ('DUPLICATE_CONFLICT','IDENTITY') AND b.status IN ('PREVIEW','FAILED')
  UNION ALL
  SELECT b.branch_id,b.id,b.filename||' · Linha '||(row->>'line'),NULL,NULL,NULL,b.actor_id,
    CASE row->>'kind' WHEN 'duplicate' THEN 'DUPLICATE_CLIENT' WHEN 'conflict' THEN 'AMBIGUOUS_CLIENT' ELSE 'INVALID_CLIENT' END,
    'Alta',concat_ws(' · ',row->>'raw',row->>'name',row->>'previous',row->>'issue'),NULL
  FROM ssa_scheduling_clients_imports b CROSS JOIN LATERAL jsonb_array_elements(b.rows) row
  WHERE b.applied_at IS NULL AND row->>'kind' IN ('duplicate','conflict','invalid')
)
SELECT findings.*, md5(jsonb_build_array(record_id,reference,kind,evidence,client_id,detail_key)::text) fingerprint FROM findings;
COMMIT;
