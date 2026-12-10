CREATE TABLE ssa_scheduling_filters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  owner_id uuid NOT NULL REFERENCES users(id),
  scope text NOT NULL CHECK (scope IN ('personal','team')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  query jsonb NOT NULL,
  hidden_columns jsonb NOT NULL,
  UNIQUE (branch_id, owner_id, scope, name)
);
CREATE INDEX ssa_scheduling_filters_team ON ssa_scheduling_filters(branch_id, name) WHERE scope='team';
