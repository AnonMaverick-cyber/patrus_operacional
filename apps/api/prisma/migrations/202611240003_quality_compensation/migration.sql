ALTER TABLE pallet_obligations ADD COLUMN "qualityPending" INTEGER NOT NULL DEFAULT 0 CHECK ("qualityPending" >= 0);
ALTER TABLE pallet_return_allocations ADD COLUMN "qualityDelta" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE pallet_compensations (
  id uuid PRIMARY KEY, "branchId" uuid NOT NULL REFERENCES branches(id),
  "counterpartyId" uuid NOT NULL REFERENCES branches(id), "palletTypeId" uuid NOT NULL REFERENCES pallet_types(id),
  quantity integer NOT NULL CHECK (quantity > 0), note text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING', "userId" uuid NOT NULL REFERENCES users(id),
  "approvedBy" uuid REFERENCES users(id), "approvedAt" timestamp(3), "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("branchId" <> "counterpartyId")
);
