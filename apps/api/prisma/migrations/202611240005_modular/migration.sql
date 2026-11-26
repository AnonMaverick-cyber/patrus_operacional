-- AlterTable
ALTER TABLE "pallet_jacks" ADD COLUMN     "driverId" UUID,
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "pallet_jack_movements" ADD COLUMN     "condition" TEXT,
ADD COLUMN     "dispatchId" UUID,
ADD COLUMN     "driverId" UUID;

-- CreateTable
CREATE TABLE "apisul_current_tracking" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "trip" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "tractor" TEXT NOT NULL,
    "trailer" TEXT NOT NULL,
    "driver" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "progress" DOUBLE PRECISION,
    "distanceKm" DOUBLE PRECISION,
    "departedAt" TIMESTAMP(3),
    "observedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "runId" UUID NOT NULL,

    CONSTRAINT "apisul_current_tracking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apisul_tracking_history" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "sourceVersion" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "apisul_tracking_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_changes" (
    "id" UUID NOT NULL,
    "batchId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" UUID NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,

    CONSTRAINT "import_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "apisul_current_tracking_branchId_trip_key" ON "apisul_current_tracking"("branchId", "trip");

-- CreateIndex
CREATE INDEX "apisul_tracking_history_branchId_createdAt_idx" ON "apisul_tracking_history"("branchId", "createdAt");

-- CreateIndex
CREATE INDEX "import_changes_batchId_idx" ON "import_changes"("batchId");

-- CreateIndex
CREATE INDEX "pallet_jacks_branchId_driverId_idx" ON "pallet_jacks"("branchId", "driverId");

-- CreateIndex
CREATE INDEX "pallet_jack_movements_driverId_createdAt_idx" ON "pallet_jack_movements"("driverId", "createdAt");

-- AddForeignKey
ALTER TABLE "pallet_jacks" ADD CONSTRAINT "pallet_jacks_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_jack_movements" ADD CONSTRAINT "pallet_jack_movements_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_jack_movements" ADD CONSTRAINT "pallet_jack_movements_dispatchId_fkey" FOREIGN KEY ("dispatchId") REFERENCES "pallet_dispatches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apisul_current_tracking" ADD CONSTRAINT "apisul_current_tracking_runId_fkey" FOREIGN KEY ("runId") REFERENCES "apisul_tracking_history"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_changes" ADD CONSTRAINT "import_changes_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

