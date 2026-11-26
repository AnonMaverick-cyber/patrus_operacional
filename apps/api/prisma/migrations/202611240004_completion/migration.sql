BEGIN;


































-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "drivers" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "import_batches" ADD COLUMN     "effectiveDate" TIMESTAMP(3),
ADD COLUMN     "headerRow" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "pallet_jacks" ADD COLUMN     "notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "pallet_obligation_movements" ADD COLUMN     "awaitingDelta" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "pallet_returns" ADD COLUMN     "creditorId" UUID,
ADD COLUMN     "departureApplied" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "direction" TEXT NOT NULL DEFAULT 'INBOUND',
ADD COLUMN     "dispatchedAt" TIMESTAMP(3),
ADD COLUMN     "expectedAt" TIMESTAMP(3),
ADD COLUMN     "rpsDate" TIMESTAMP(3),
ADD COLUMN     "senderId" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "pallet_transfers" ADD COLUMN     "confirmationSource" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "externalOrigin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manifest" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "pallet_types" ADD COLUMN     "notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "branchId" UUID;

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "effectiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mfaLastStep" BIGINT,
ADD COLUMN     "mfaPendingSecret" TEXT,
ADD COLUMN     "mfaSecret" TEXT,
ADD COLUMN     "preferences" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "category" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "owner" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "user_branches" (
    "userId" UUID NOT NULL,
    "branchId" UUID NOT NULL,

    CONSTRAINT "user_branches_pkey" PRIMARY KEY ("userId","branchId")
);

-- CreateTable
CREATE TABLE "pallet_jack_maintenance" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "jackId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PREVENTIVE',
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "responsible" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "intervalDays" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "checklist" JSONB NOT NULL DEFAULT '{}',
    "notes" TEXT NOT NULL DEFAULT '',
    "resolution" TEXT NOT NULL DEFAULT '',
    "userId" UUID NOT NULL,
    "completedBy" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_jack_maintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_actions" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "fromLocation" TEXT,
    "toLocation" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" UUID NOT NULL,
    "approvedBy" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "obligation_adjustments" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" UUID NOT NULL,
    "approvedBy" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "obligation_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_records" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "targetId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_runs" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "filename" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pallet_jack_maintenance_code_key" ON "pallet_jack_maintenance"("code");

-- CreateIndex
CREATE INDEX "pallet_jack_maintenance_branchId_status_dueDate_idx" ON "pallet_jack_maintenance"("branchId", "status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "stock_actions_code_key" ON "stock_actions"("code");

-- CreateIndex
CREATE INDEX "stock_actions_branchId_status_idx" ON "stock_actions"("branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "import_records_branchId_sourceKey_key" ON "import_records"("branchId", "sourceKey");

-- CreateIndex
CREATE INDEX "job_runs_kind_startedAt_idx" ON "job_runs"("kind", "startedAt");

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_branches" ADD CONSTRAINT "user_branches_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_jack_maintenance" ADD CONSTRAINT "pallet_jack_maintenance_jackId_fkey" FOREIGN KEY ("jackId") REFERENCES "pallet_jacks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE stock_movements DISABLE TRIGGER protect_stock_ledger;
ALTER TABLE pallet_obligation_movements DISABLE TRIGGER protect_obligation_ledger;
UPDATE stock_movements SET "effectiveAt"="createdAt";
UPDATE pallet_obligation_movements SET "effectiveAt"="createdAt";
INSERT INTO user_branches ("userId","branchId") SELECT id,"branchId" FROM users ON CONFLICT DO NOTHING;
INSERT INTO pallet_obligation_movements (id,"obligationId","branchId","confirmedDelta","settledDelta","awaitingDelta","operationId",kind,note,"userId","createdAt","effectiveAt")
SELECT gen_random_uuid(),o.id,o."branchId",0,0,o.original,o."documentId",'TRANSFER_DISPATCH','Reconciliação de razão anterior à atualização',t."userId",o."createdAt",o."createdAt"
FROM pallet_obligations o JOIN pallet_transfers t ON t.id=o."documentId"
WHERE o.kind='BRANCH' AND EXISTS(SELECT 1 FROM stock_movements s WHERE s."operationId"=t.id AND s.kind='TRANSFER_DISPATCH');
UPDATE pallet_obligation_movements m SET "awaitingDelta"=-m."confirmedDelta" WHERE m.kind IN ('RECEIPT','DISCREPANCY') AND m."confirmedDelta">0;
UPDATE pallet_obligation_movements m SET "awaitingDelta"=-o.original FROM pallet_obligations o WHERE m."obligationId"=o.id AND o.kind='BRANCH' AND m.kind='REVERSAL' AND m."operationId"=o."documentId";
INSERT INTO pallet_obligation_movements (id,"obligationId","branchId","confirmedDelta","settledDelta","awaitingDelta","operationId",kind,note,"userId","createdAt","effectiveAt")
SELECT gen_random_uuid(),o.id,o."branchId",0,0,-d.quantity,d.id,'DISCREPANCY',COALESCE(d."resolutionNote",'Resolução anterior à atualização'),COALESCE(d."resolvedBy",d."userId"::text)::uuid,d."resolvedAt",d."resolvedAt"
FROM transfer_discrepancies d JOIN pallet_transfer_items i ON i."transferId"=d."transferId" AND i."palletTypeId"=d."palletTypeId" JOIN pallet_obligations o ON o."itemId"=i.id
WHERE d.status='RESOLVED' AND d.resolution<>'CONFIRMED';
ALTER TABLE stock_movements ENABLE TRIGGER protect_stock_ledger;
ALTER TABLE pallet_obligation_movements ENABLE TRIGGER protect_obligation_ledger;
UPDATE pallet_returns SET "creditorId"="branchId", "senderId"=CASE WHEN kind='BRANCH' THEN "counterpartyId" ELSE NULL END;
ALTER TABLE stock_actions ADD CONSTRAINT stock_action_positive CHECK(quantity>0);
ALTER TABLE obligation_adjustments ADD CONSTRAINT liability_adjust_positive CHECK(quantity>0);
ALTER TABLE pallet_jack_maintenance ADD CONSTRAINT maintenance_interval CHECK("intervalDays">=0);
ALTER TABLE stock_actions ADD FOREIGN KEY ("branchId") REFERENCES branches(id), ADD FOREIGN KEY("palletTypeId") REFERENCES pallet_types(id), ADD FOREIGN KEY("userId") REFERENCES users(id);
ALTER TABLE obligation_adjustments ADD FOREIGN KEY("obligationId") REFERENCES pallet_obligations(id), ADD FOREIGN KEY("branchId") REFERENCES branches(id), ADD FOREIGN KEY("userId") REFERENCES users(id);
ALTER TABLE import_records ADD FOREIGN KEY("batchId") REFERENCES import_batches(id), ADD FOREIGN KEY("branchId") REFERENCES branches(id);
CREATE INDEX stock_movements_effective ON stock_movements("branchId","effectiveAt");
CREATE INDEX obligation_movements_effective ON pallet_obligation_movements("branchId","effectiveAt");
COMMIT;
