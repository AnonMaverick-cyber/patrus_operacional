CREATE TABLE ssa_snapshot_records (
 branch_id uuid NOT NULL REFERENCES branches,
 day date NOT NULL,
 kind text NOT NULL CHECK(kind IN ('documents','yard','appointments','treatments')),
 record_id text NOT NULL,
 data jsonb NOT NULL,
 PRIMARY KEY(branch_id,day,kind,record_id),
 FOREIGN KEY(branch_id,day) REFERENCES ssa_daily_snapshots(branch_id,day)
);
CREATE INDEX ssa_snapshot_bucket ON ssa_snapshot_records(branch_id,day,(data->>'bucket')) WHERE kind='documents';
CREATE TABLE ssa_alert_states (
 branch_id uuid NOT NULL REFERENCES branches,
 key text NOT NULL,
 fingerprint text NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 active boolean NOT NULL DEFAULT true,
 changed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(branch_id,key)
);
