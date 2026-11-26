CREATE TABLE ssa_customer_procedures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches,
  cnpj text NOT NULL CHECK(cnpj ~ '^[0-9]{14}$'),
  sap_code text NOT NULL DEFAULT '',
  store_code text NOT NULL DEFAULT '',
  name text NOT NULL,
  original_classification text NOT NULL DEFAULT '',
  procedure text NOT NULL DEFAULT '',
  scheduling_required boolean,
  source_file text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL REFERENCES users,
  UNIQUE(branch_id,cnpj)
);
CREATE INDEX ssa_customer_name ON ssa_customer_procedures(branch_id,name);
CREATE INDEX ssa_document_customer ON logistics_documents(branch_id,(data->>'O'));
