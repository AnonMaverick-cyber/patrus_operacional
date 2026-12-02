CREATE TABLE ssa_occurrence_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  file_hash text NOT NULL,
  filename text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(branch_id,file_hash)
);
CREATE TABLE ssa_occurrence_source_rows (
  source_id uuid NOT NULL REFERENCES ssa_occurrence_sources(id),
  row_no integer NOT NULL CHECK (row_no > 1),
  data jsonb NOT NULL,
  PRIMARY KEY(source_id,row_no)
);
