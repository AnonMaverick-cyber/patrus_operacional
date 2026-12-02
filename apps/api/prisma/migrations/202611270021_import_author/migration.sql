ALTER TABLE data_import_batches ADD COLUMN actor_name text, ADD COLUMN actor_username text, ADD COLUMN reference_source text NOT NULL DEFAULT 'declared';
UPDATE data_import_batches b SET actor_name=u.name,actor_username=u.username FROM users u WHERE u.id=b.actor_id;
