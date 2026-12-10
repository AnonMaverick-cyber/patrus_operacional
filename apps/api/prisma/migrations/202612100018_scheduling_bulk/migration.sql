BEGIN;
ALTER TABLE ssa_scheduling_work ADD COLUMN priority text
  CHECK (priority IN ('Baixa','Normal','Alta','Crítica'));
ALTER TABLE ssa_scheduling_work_events DROP CONSTRAINT ssa_scheduling_work_events_action_check,
  ADD CHECK (action IN ('claim','release','transfer','status','clear','comment','priority','support','restore'));

CREATE TABLE ssa_scheduling_bulk_previews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  command jsonb NOT NULL,
  items jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes'
);
CREATE INDEX ssa_scheduling_bulk_expiry ON ssa_scheduling_bulk_previews(expires_at);
COMMIT;
