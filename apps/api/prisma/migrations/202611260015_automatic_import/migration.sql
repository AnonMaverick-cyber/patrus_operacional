ALTER TABLE data_import_batches ADD COLUMN auto_publish boolean NOT NULL DEFAULT false;
CREATE INDEX ssa_import_automatic_pending ON data_import_batches(created_at)
WHERE auto_publish AND status='PREVIEW';
