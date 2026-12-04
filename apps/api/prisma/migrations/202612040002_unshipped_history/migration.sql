ALTER TABLE ssa_unshipped_runs ADD COLUMN coverage text, ADD COLUMN published_by uuid, ADD COLUMN comparison jsonb;
CREATE TABLE ssa_unshipped_changes(
 run_id uuid NOT NULL REFERENCES ssa_unshipped_runs(id),document_key text NOT NULL,
 kind text NOT NULL,previous_run uuid REFERENCES ssa_unshipped_runs(id),
 PRIMARY KEY(run_id,document_key)
);
CREATE INDEX ON ssa_unshipped_changes(document_key,run_id);
CREATE TABLE ssa_unshipped_actions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),run_id uuid NOT NULL,
 document_key text NOT NULL,rule text NOT NULL,state text NOT NULL,actor_id uuid NOT NULL,
 note text, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(run_id,document_key) REFERENCES ssa_unshipped_rows(run_id,document_key)
);
CREATE INDEX ON ssa_unshipped_actions(document_key,rule,recorded_at DESC);
