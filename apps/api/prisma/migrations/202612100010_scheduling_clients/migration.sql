CREATE TABLE ssa_scheduling_clients_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  filename text NOT NULL,
  rows jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  selected integer[],
  UNIQUE (branch_id, id)
);

CREATE INDEX ssa_scheduling_clients_imports_recent ON ssa_scheduling_clients_imports(branch_id, created_at DESC);

CREATE TABLE ssa_scheduling_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  cnpj_normalized text NOT NULL CHECK (cnpj_normalized ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  cnpj_display text GENERATED ALWAYS AS (
    substr(cnpj_normalized,1,2)||'.'||substr(cnpj_normalized,3,3)||'.'||substr(cnpj_normalized,6,3)
    ||'/'||substr(cnpj_normalized,9,4)||'-'||substr(cnpj_normalized,13,2)
  ) STORED,
  legal_name text NOT NULL CHECK (length(trim(legal_name)) BETWEEN 1 AND 250),
  trade_name text NOT NULL DEFAULT '',
  client_code text NOT NULL DEFAULT '',
  economic_group text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','SUSPENDED')),
  origin text NOT NULL CHECK (origin IN ('MANUAL','IMPORT')),
  last_batch_id uuid,
  updated_by uuid NOT NULL REFERENCES users(id),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, cnpj_normalized),
  UNIQUE (branch_id, id),
  FOREIGN KEY (branch_id, last_batch_id) REFERENCES ssa_scheduling_clients_imports(branch_id, id)
);

CREATE INDEX ssa_scheduling_clients_list ON ssa_scheduling_clients(branch_id, legal_name, id);

CREATE TABLE ssa_scheduling_clients_history (
  branch_id uuid NOT NULL,
  client_id uuid NOT NULL,
  version integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  batch_id uuid,
  changed_at timestamptz NOT NULL,
  before_data jsonb,
  after_data jsonb NOT NULL,
  PRIMARY KEY (branch_id, client_id, version),
  FOREIGN KEY (branch_id, client_id) REFERENCES ssa_scheduling_clients(branch_id, id),
  FOREIGN KEY (branch_id, batch_id) REFERENCES ssa_scheduling_clients_imports(branch_id, id)
);

CREATE FUNCTION ssa_scheduling_clients_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO ssa_scheduling_clients_history(branch_id, client_id, version, actor_id, batch_id, changed_at, before_data, after_data)
  VALUES(NEW.branch_id, NEW.id, NEW.version, NEW.updated_by, NEW.last_batch_id, NEW.updated_at,
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END, to_jsonb(NEW));
  RETURN NULL;
END;
$$;
CREATE TRIGGER ssa_scheduling_clients_changes AFTER INSERT OR UPDATE ON ssa_scheduling_clients
FOR EACH ROW EXECUTE FUNCTION ssa_scheduling_clients_record_history();
