CREATE TABLE ssa_unshipped_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL,
  actor_id uuid NOT NULL, filename text NOT NULL, hash text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz,
  report jsonb NOT NULL, UNIQUE (branch_id,hash)
);
CREATE INDEX ON ssa_unshipped_runs(branch_id,published_at DESC);
CREATE TABLE ssa_unshipped_rows (
  run_id uuid NOT NULL REFERENCES ssa_unshipped_runs(id), document_key text NOT NULL,
  line integer NOT NULL, payload jsonb NOT NULL, raw_cells jsonb NOT NULL,
  rules text[] NOT NULL, PRIMARY KEY(run_id,document_key)
);
CREATE INDEX ON ssa_unshipped_rows(run_id,(payload->>'document_number'));
CREATE INDEX ON ssa_unshipped_rows USING gin(rules);
