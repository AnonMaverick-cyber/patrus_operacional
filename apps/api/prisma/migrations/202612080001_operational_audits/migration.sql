CREATE TABLE ssa_audit_imports (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  filename text NOT NULL,
  file_hash text NOT NULL,
  reference_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  row_count integer NOT NULL CHECK (row_count > 0),
  applied integer NOT NULL CHECK (applied >= 0 AND applied <= row_count),
  PRIMARY KEY (branch_id, id),
  UNIQUE (branch_id, file_hash, reference_at)
);

CREATE INDEX ssa_audit_imports_recent_idx ON ssa_audit_imports (branch_id, received_at DESC, id);

CREATE TABLE ssa_audit_processes (
  branch_id uuid NOT NULL,
  process_key text NOT NULL,
  import_id uuid NOT NULL,
  reference_at timestamptz NOT NULL,
  PRIMARY KEY (branch_id, process_key),
  FOREIGN KEY (branch_id, import_id) REFERENCES ssa_audit_imports (branch_id, id)
);

CREATE TABLE ssa_audit_rows (
  branch_id uuid NOT NULL,
  import_id uuid NOT NULL,
  process_key text NOT NULL,
  row_key text NOT NULL,
  process_number text NOT NULL,
  document_number text,
  process_status text NOT NULL,
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  last_scan_at timestamptz,
  document_status text,
  city text,
  route text,
  volumes integer,
  fields jsonb NOT NULL,
  PRIMARY KEY (branch_id, import_id, row_key),
  FOREIGN KEY (branch_id, import_id) REFERENCES ssa_audit_imports (branch_id, id)
);

CREATE INDEX ssa_audit_rows_process_idx ON ssa_audit_rows (branch_id, import_id, process_key);
