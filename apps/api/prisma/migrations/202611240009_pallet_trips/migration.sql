-- Travel accountability is independent from the historical stock ledger.
CREATE TABLE pallet_trip_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('TRANSFER','MIXED')),
  trip text NOT NULL CHECK(length(trim(trip))>0), origin_id uuid NOT NULL REFERENCES branches,
  destination_id uuid REFERENCES branches, driver_id uuid REFERENCES drivers, trailer text, rps text,
  quantity integer NOT NULL CHECK(quantity>0), returned integer NOT NULL DEFAULT 0 CHECK(returned BETWEEN 0 AND quantity),
  accounted boolean NOT NULL DEFAULT false, issued_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),user_id uuid NOT NULL REFERENCES users,
  CHECK((kind='MIXED' AND driver_id IS NOT NULL AND destination_id IS NULL AND trailer IS NULL AND rps IS NULL)
      OR (kind='TRANSFER' AND driver_id IS NULL AND destination_id IS NOT NULL AND origin_id<>destination_id AND trailer IS NOT NULL AND rps IS NOT NULL))
);
CREATE UNIQUE INDEX pallet_trip_issue_number ON pallet_trip_issues(origin_id,upper(trim(trip)));
CREATE UNIQUE INDEX pallet_trip_transfer_rps ON pallet_trip_issues(origin_id,upper(trim(rps))) WHERE rps IS NOT NULL;
CREATE INDEX pallet_trip_driver_date ON pallet_trip_issues(driver_id,issued_at DESC);
CREATE INDEX pallet_trip_incoming ON pallet_trip_issues(destination_id,issued_at DESC);
CREATE TABLE pallet_trip_accountings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), issue_id uuid REFERENCES pallet_trip_issues,
  dispatch_id uuid REFERENCES pallet_dispatches, transfer_id uuid REFERENCES pallet_transfers,
  quantity integer NOT NULL CHECK(quantity>=0), recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  user_id uuid NOT NULL REFERENCES users, note text NOT NULL DEFAULT '',
  CHECK(num_nonnulls(issue_id,dispatch_id,transfer_id)=1)
);
CREATE INDEX pallet_trip_new_returns ON pallet_trip_accountings(issue_id);
CREATE INDEX pallet_trip_old_dispatch_returns ON pallet_trip_accountings(dispatch_id);
CREATE INDEX pallet_trip_old_transfer_returns ON pallet_trip_accountings(transfer_id);
CREATE TRIGGER protect_pallet_trip_receipt BEFORE UPDATE OR DELETE ON pallet_trip_accountings FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
CREATE VIEW pallet_trip_register AS
WITH obligations AS (
  SELECT "documentId" AS ref,sum(settled)::int settled,sum(confirmed-settled)::int pending,sum(awaiting)::int awaiting
  FROM pallet_obligations WHERE status NOT IN ('REVERSED','CANCELLED') GROUP BY "documentId"
), rows AS (
 SELECT p.id,p.kind,p.trip,p.issued_at AS date,p.driver_id AS "driverId",p.origin_id AS "originId",p.destination_id AS "destinationId",
 p.trailer,p.rps,p.quantity,p.returned,CASE WHEN kind='MIXED' THEN quantity-returned ELSE 0 END pending,
 CASE WHEN kind='TRANSFER' THEN 'TRANSFERRED' WHEN returned=quantity THEN 'SETTLED' WHEN returned>0 THEN 'PARTIAL' WHEN accounted THEN 'PENDING' ELSE 'WAITING' END status,false legacy,
 NULL::text AS legacy_driver FROM pallet_trip_issues p
 UNION ALL SELECT d.id,'MIXED',d.trip,d.date AT TIME ZONE 'UTC',d."driverId",d."branchId",NULL::uuid,d.trailer,NULL::text,
 COALESCE(i.quantity,0),COALESCE(o.settled,0),coalesce(o.pending,0),
 CASE WHEN d.status IN ('REVERSED','CANCELLED') THEN d.status WHEN o.ref IS NULL THEN 'UNVERIFIED'
 WHEN o.pending=0 THEN 'SETTLED' WHEN o.settled>0 THEN 'PARTIAL' WHEN EXISTS(SELECT FROM pallet_trip_accountings r WHERE r.dispatch_id=d.id)
 THEN 'PENDING' ELSE 'WAITING' END,true,NULL::text
 FROM pallet_dispatches d LEFT JOIN (SELECT "dispatchId" ref,sum(quantity)::int quantity FROM pallet_dispatch_items GROUP BY "dispatchId")i ON i.ref=d.id
 LEFT JOIN obligations o ON o.ref=d.id
 UNION ALL SELECT t.id,'TRANSFER',t.trip,t.date AT TIME ZONE 'UTC',NULL::uuid,t."originId",t."destinationId",t.trailer,t.rps,
 COALESCE(i.quantity,0),COALESCE(o.settled,0),COALESCE(o.pending,0),
 CASE WHEN t.status IN ('REVERSED','CANCELLED') THEN t.status WHEN t.kind='DEFINITIVE' THEN 'TRANSFERRED'
 WHEN o.ref IS NULL THEN 'UNVERIFIED' WHEN o.pending=0 AND o.awaiting=0 THEN 'SETTLED' WHEN o.settled>0 THEN 'PARTIAL'
 WHEN o.pending>0 THEN 'PENDING' ELSE 'WAITING' END,true,t.driver
 FROM pallet_transfers t LEFT JOIN (SELECT "transferId" ref,sum(quantity)::int quantity FROM pallet_transfer_items GROUP BY "transferId")i ON i.ref=t.id
 LEFT JOIN obligations o ON o.ref=t.id
)
SELECT r.*,COALESCE(d.name,r.legacy_driver) AS driver,b.code AS origin,c.code AS destination FROM rows r
JOIN branches b ON b.id=r."originId" LEFT JOIN branches c ON c.id=r."destinationId" LEFT JOIN drivers d ON d.id=r."driverId";
