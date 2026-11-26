ALTER TABLE data_import_batches ADD COLUMN sheet_name text;
ALTER TABLE data_import_batches DROP CONSTRAINT data_import_batches_branch_id_file_hash_reference_at_mode_key;
CREATE UNIQUE INDEX ssa_import_file_identity ON data_import_batches(branch_id,file_hash,reference_at,mode,(coalesce(sheet_name,'')));
ALTER TABLE data_import_staging ADD COLUMN source_fields text[];
ALTER TABLE data_import_staging ADD COLUMN source_extra jsonb NOT NULL DEFAULT '{}';
ALTER TABLE logistics_document_versions ADD COLUMN source_data jsonb;
ALTER TABLE logistics_document_versions ADD COLUMN source_extra jsonb NOT NULL DEFAULT '{}';
ALTER TABLE logistics_document_versions ADD COLUMN extra jsonb NOT NULL DEFAULT '{}';
ALTER TABLE logistics_documents ADD COLUMN extra jsonb NOT NULL DEFAULT '{}';
CREATE TABLE logistics_document_identities (
 branch_id uuid NOT NULL REFERENCES branches(id),
 composite_key text NOT NULL,
 document_id uuid NOT NULL REFERENCES logistics_documents(id),
 PRIMARY KEY(branch_id,composite_key)
);
CREATE INDEX ssa_identity_document ON logistics_document_identities(document_id);
INSERT INTO logistics_document_identities SELECT branch_id,composite_key,id FROM logistics_documents;
