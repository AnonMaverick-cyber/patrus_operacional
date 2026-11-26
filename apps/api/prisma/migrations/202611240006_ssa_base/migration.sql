CREATE TABLE data_import_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 branch_id uuid NOT NULL REFERENCES branches(id),
 actor_id uuid NOT NULL REFERENCES users(id),
 filename text NOT NULL, extension text NOT NULL, file_hash text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('incremental','full','historical')),
 reference_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 published_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), lease uuid,
 status text NOT NULL DEFAULT 'PROCESSING' CHECK(status IN ('PROCESSING','PREVIEW','PUBLISHED','FAILED','REVERTED')),
 stats jsonb NOT NULL DEFAULT '{}', UNIQUE(branch_id,file_hash,reference_at,mode)
);
CREATE INDEX ssa_import_reference ON data_import_batches(branch_id,reference_at DESC);
CREATE TABLE logistics_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches(id),
 composite_key text NOT NULL, access_key text, data jsonb NOT NULL, reference_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), missing boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
 UNIQUE(branch_id,composite_key), UNIQUE(branch_id,access_key)
);
CREATE TABLE data_import_staging (
 batch_id uuid NOT NULL REFERENCES data_import_batches(id), row_no integer NOT NULL,
 composite_key text NOT NULL, access_key text, data jsonb NOT NULL,
 document_id uuid, PRIMARY KEY(batch_id,row_no)
);
CREATE INDEX ssa_stage_identity ON data_import_staging(batch_id,composite_key);
CREATE INDEX ssa_stage_fiscal ON data_import_staging(batch_id,access_key);
CREATE TABLE data_import_errors (
 batch_id uuid NOT NULL REFERENCES data_import_batches(id), row_no integer NOT NULL,
 kind text NOT NULL, reason text NOT NULL,
 PRIMARY KEY(batch_id,row_no,kind)
);
CREATE TABLE logistics_document_versions (
 document_id uuid NOT NULL REFERENCES logistics_documents(id),
 batch_id uuid NOT NULL REFERENCES data_import_batches(id),
 reference_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 data jsonb NOT NULL, composite_key text NOT NULL, access_key text, missing boolean NOT NULL DEFAULT false,
 PRIMARY KEY(document_id,batch_id)
);
CREATE INDEX ssa_version_asof ON logistics_document_versions(document_id,reference_at DESC,received_at DESC);
CREATE INDEX ssa_version_batch ON logistics_document_versions(batch_id);
CREATE INDEX ssa_number ON logistics_documents(branch_id,(data->>'E'));
CREATE INDEX ssa_delivery ON logistics_documents(branch_id,(data->>'U'));
CREATE INDEX ssa_location ON logistics_documents(branch_id,(data->>'AE'));
CREATE INDEX ssa_status ON logistics_documents(branch_id,(data->>'AD'));
CREATE INDEX ssa_due ON logistics_documents(branch_id,(COALESCE(data->>'X',data->>'W')));
CREATE INDEX ssa_trip ON logistics_documents(branch_id,(data->>'BB'));
CREATE INDEX ssa_plate ON logistics_documents(branch_id,(data->>'BC'));
CREATE INDEX ssa_occurrence ON logistics_documents(branch_id,(data->>'AL'));
CREATE INDEX ssa_updated ON logistics_documents(branch_id,updated_at DESC);
