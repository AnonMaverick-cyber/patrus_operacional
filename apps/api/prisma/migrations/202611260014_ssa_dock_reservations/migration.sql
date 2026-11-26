CREATE TABLE ssa_dock_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),branch_id uuid NOT NULL REFERENCES branches(id),
 dock_id uuid NOT NULL,trip text NOT NULL,note text NOT NULL,user_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),ended_at timestamptz,end_reason text,
 FOREIGN KEY(branch_id,dock_id) REFERENCES ssa_docks(branch_id,id)
);
CREATE UNIQUE INDEX ssa_dock_reservation_active ON ssa_dock_reservations(dock_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX ssa_trip_reservation_active ON ssa_dock_reservations(branch_id,trip) WHERE ended_at IS NULL;
CREATE TABLE ssa_yard_queue (
 branch_id uuid NOT NULL REFERENCES branches(id),trip text NOT NULL,position integer NOT NULL CHECK(position>0),
 note text NOT NULL,user_id uuid NOT NULL REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(branch_id,trip),UNIQUE(branch_id,position),FOREIGN KEY(branch_id,trip) REFERENCES ssa_unloading(branch_id,trip)
);
