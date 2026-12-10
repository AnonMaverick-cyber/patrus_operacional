CREATE UNIQUE INDEX ssa_scheduling_document_branch_id ON logistics_documents(branch_id, id);

CREATE TABLE ssa_scheduling_work (
  branch_id uuid NOT NULL,
  document_id uuid NOT NULL,
  owner_id uuid REFERENCES users(id),
  status text CHECK (status IN ('Pendente', 'Em análise', 'Resolvido', 'Sobra', 'Não localizado')),
  reason text CHECK (reason IN ('Volume não localizado', 'Documento não localizado', 'Divergência de identificação', 'Outro')),
  version integer NOT NULL CHECK (version > 0),
  PRIMARY KEY (branch_id, document_id),
  FOREIGN KEY (branch_id, document_id) REFERENCES logistics_documents(branch_id, id),
  CHECK ((status IS NOT DISTINCT FROM 'Não localizado') = (reason IS NOT NULL))
);
CREATE INDEX ssa_scheduling_work_owner ON ssa_scheduling_work(branch_id, owner_id);

CREATE TABLE ssa_scheduling_work_events (
  branch_id uuid NOT NULL,
  document_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  action text NOT NULL CHECK (action IN ('claim', 'release', 'transfer', 'status', 'clear', 'comment')),
  actor_id uuid NOT NULL REFERENCES users(id),
  actor_name text NOT NULL,
  previous jsonb NOT NULL,
  current jsonb NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (branch_id, document_id, version),
  FOREIGN KEY (branch_id, document_id) REFERENCES ssa_scheduling_work(branch_id, document_id)
);
