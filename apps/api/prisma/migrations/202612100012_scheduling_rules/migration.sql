-- BL is the canonical first "Usuário alterou" field in the published Benner data.
CREATE FUNCTION ssa_scheduling_user_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT nullif(lower(trim(regexp_replace(replace(value, chr(160), ' '), '[[:space:]]+', ' ', 'g'))), '')
$$;

CREATE FUNCTION ssa_scheduling_programmed(occurrence text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(strpos(ssa_search_text(ssa_scheduling_user_key(occurrence)), 'entrega programada') > 0, false)
$$;

CREATE TABLE ssa_scheduling_rules (
  branch_id uuid NOT NULL REFERENCES branches(id),
  source_user_key text NOT NULL,
  source_user text NOT NULL,
  classification text NOT NULL CHECK (classification IN ('SIM', 'NAO', 'UNCLASSIFIED')),
  needs_review boolean NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY (branch_id, source_user_key),
  CHECK (ssa_scheduling_user_key(source_user) IS NOT DISTINCT FROM source_user_key)
);

CREATE INDEX ssa_scheduling_rule_history ON audit_logs ("branchId", "recordId", "createdAt" DESC)
WHERE module = 'scheduling-rules';
