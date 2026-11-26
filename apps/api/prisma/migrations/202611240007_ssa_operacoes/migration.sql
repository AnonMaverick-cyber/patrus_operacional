CREATE TABLE ssa_docks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches,
  name text NOT NULL, status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','blocked','maintenance','loading')),
  UNIQUE(branch_id,name), UNIQUE(branch_id,id)
);
CREATE TABLE ssa_unloading (
  branch_id uuid NOT NULL REFERENCES branches, trip text NOT NULL,
  status text NOT NULL CHECK(status IN ('arrived','assigned','positioned','unloading','paused','finished','checking','released')),
  dock_id uuid, expected integer NOT NULL CHECK(expected >= 0), documents integer NOT NULL, confirmed integer NOT NULL DEFAULT 0 CHECK(confirmed >= 0),
  driver text NOT NULL, tractor text NOT NULL, trailers text NOT NULL, checker text NOT NULL DEFAULT '', team text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1, arrived_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, paused_at timestamptz,
  pause_seconds integer NOT NULL DEFAULT 0, finished_at timestamptz, released_at timestamptz,
  PRIMARY KEY(branch_id,trip), FOREIGN KEY(branch_id,dock_id) REFERENCES ssa_docks(branch_id,id)
);
CREATE UNIQUE INDEX ssa_single_dock ON ssa_unloading(dock_id) WHERE status<>'released';
CREATE TABLE ssa_manifest (
  branch_id uuid NOT NULL, trip text NOT NULL, document_id uuid NOT NULL REFERENCES logistics_documents, expected integer NOT NULL,
  PRIMARY KEY(branch_id,trip,document_id), FOREIGN KEY(branch_id,trip) REFERENCES ssa_unloading
);
CREATE INDEX ssa_manifest_document ON ssa_manifest(document_id);
CREATE TABLE ssa_events (
  seq bigserial PRIMARY KEY, branch_id uuid NOT NULL REFERENCES branches, user_id uuid NOT NULL REFERENCES users,
  trip text, kind text NOT NULL, detail jsonb NOT NULL, request_key uuid, fingerprint text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (branch_id,user_id,request_key)
);
CREATE INDEX ssa_events_feed ON ssa_events(branch_id,seq);
CREATE INDEX ssa_events_trip ON ssa_events(branch_id,trip,created_at);
CREATE TABLE ssa_volume_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL, trip text NOT NULL, quantity integer NOT NULL CHECK(quantity>0),
  scan text, FOREIGN KEY(branch_id,trip) REFERENCES ssa_unloading, UNIQUE(branch_id,trip,scan)
);
CREATE TABLE ssa_discrepancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL, trip text NOT NULL, kind text NOT NULL, quantity integer NOT NULL,
  note text NOT NULL, user_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(branch_id,trip) REFERENCES ssa_unloading
);
CREATE TABLE ssa_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches, status text NOT NULL,
  window_start timestamptz, window_end timestamptz, protocol text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', details jsonb NOT NULL DEFAULT '{}',
  confirmed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), user_id uuid NOT NULL REFERENCES users, version int NOT NULL DEFAULT 1,
  CHECK (window_end IS NULL OR window_start<=window_end), CHECK(status<>'confirmed' OR (window_end IS NOT NULL AND window_start IS NOT NULL))
);
CREATE INDEX ssa_appointments_calendar ON ssa_appointments(branch_id,window_start);
CREATE TABLE ssa_appointment_documents (
  appointment_id uuid NOT NULL REFERENCES ssa_appointments, document_id uuid NOT NULL REFERENCES logistics_documents, PRIMARY KEY(appointment_id,document_id)
);
CREATE INDEX ssa_appointments_by_doc ON ssa_appointment_documents(document_id);
CREATE TABLE ssa_treatments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches, document_id uuid NOT NULL REFERENCES logistics_documents,
  assignee_id uuid REFERENCES users, status text NOT NULL, note text NOT NULL, next_action text NOT NULL, due_at timestamptz, user_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ssa_treatments_doc ON ssa_treatments(branch_id,document_id,created_at DESC);
CREATE TABLE ssa_priority_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches, document_id uuid REFERENCES logistics_documents,
  trip text, priority text NOT NULL CHECK(priority IN ('P0','P1','P2','P3','P4')), note text NOT NULL, user_id uuid NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK(num_nonnulls(document_id,trip)=1)
);
CREATE INDEX ssa_priority_trip ON ssa_priority_overrides(branch_id,trip,created_at DESC);
CREATE INDEX ssa_priority_doc ON ssa_priority_overrides(branch_id,document_id,created_at DESC);
CREATE TABLE ssa_pallet_links (
  branch_id uuid NOT NULL REFERENCES branches, trip text NOT NULL, transfer_id uuid NOT NULL REFERENCES pallet_transfers,
  PRIMARY KEY(branch_id,transfer_id), note text NOT NULL, user_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ssa_tracking_events (
  id bigserial PRIMARY KEY, branch_id uuid NOT NULL REFERENCES branches, tracking_trip text NOT NULL, run_id uuid NOT NULL REFERENCES apisul_tracking_history,
  observed_at timestamptz, captured_at timestamptz NOT NULL, data jsonb NOT NULL
);
CREATE INDEX ssa_tracking_history ON ssa_tracking_events(branch_id,tracking_trip,captured_at DESC,id DESC);
CREATE TABLE ssa_tracking_matches (
  branch_id uuid NOT NULL REFERENCES branches, tracking_trip text NOT NULL, trip text NOT NULL, note text NOT NULL,
  user_id uuid NOT NULL REFERENCES users, captured_at timestamptz NOT NULL, PRIMARY KEY(branch_id,tracking_trip)
);

