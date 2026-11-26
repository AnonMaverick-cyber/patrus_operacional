-- CreateTable
CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'BA',
    "address" TEXT NOT NULL DEFAULT '',
    "contact" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "returnDays" INTEGER NOT NULL DEFAULT 7,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "registration" TEXT NOT NULL DEFAULT '',
    "position" TEXT NOT NULL DEFAULT '',
    "department" TEXT NOT NULL DEFAULT 'Operacional',
    "branchId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'OPERATOR',
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "passwordHash" TEXT NOT NULL,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "temporaryExpiresAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "csrf" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drivers" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "registration" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "plate" TEXT NOT NULL,
    "fleetCode" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL DEFAULT 'Caminhão',
    "brand" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_types" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'UN',
    "dimensions" TEXT NOT NULL DEFAULT '',
    "minimum" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "pallet_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_stock_locations" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "location" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pallet_stock_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "location" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "operationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_dispatches" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "trailer" TEXT NOT NULL DEFAULT '',
    "route" TEXT NOT NULL DEFAULT '',
    "trip" TEXT NOT NULL DEFAULT '',
    "document" TEXT NOT NULL DEFAULT '',
    "checker" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_dispatch_items" (
    "id" UUID NOT NULL,
    "dispatchId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "pallet_dispatch_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_transfers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "originId" UUID NOT NULL,
    "destinationId" UUID NOT NULL,
    "rps" TEXT NOT NULL,
    "rpsDate" TIMESTAMP(3) NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "expectedAt" TIMESTAMP(3),
    "driver" TEXT NOT NULL,
    "tractor" TEXT NOT NULL,
    "trailer" TEXT NOT NULL,
    "trip" TEXT NOT NULL DEFAULT '',
    "checker" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'LOAN',
    "status" TEXT NOT NULL DEFAULT 'IN_TRANSIT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_transfer_items" (
    "id" UUID NOT NULL,
    "transferId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "received" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pallet_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_receipts" (
    "id" UUID NOT NULL,
    "transferId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "checker" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "quantities" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfer_discrepancies" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "transferId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolutionNote" TEXT,
    "userId" UUID NOT NULL,
    "resolvedBy" TEXT,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "transfer_discrepancies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_obligations" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "counterpartyId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "documentId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "original" INTEGER NOT NULL,
    "confirmed" INTEGER NOT NULL DEFAULT 0,
    "settled" INTEGER NOT NULL DEFAULT 0,
    "awaiting" INTEGER NOT NULL DEFAULT 0,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_obligations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_obligation_movements" (
    "id" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "confirmedDelta" INTEGER NOT NULL,
    "settledDelta" INTEGER NOT NULL,
    "operationId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_obligation_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_returns" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "branchId" UUID NOT NULL,
    "counterpartyId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "rps" TEXT,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vehicle" TEXT NOT NULL DEFAULT '',
    "trailer" TEXT NOT NULL DEFAULT '',
    "driver" TEXT NOT NULL DEFAULT '',
    "checker" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedAt" TIMESTAMP(3),

    CONSTRAINT "pallet_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_return_allocations" (
    "id" UUID NOT NULL,
    "returnId" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "good" INTEGER NOT NULL,
    "damaged" INTEGER NOT NULL,
    "settled" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pallet_return_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "palletTypeId" UUID NOT NULL,
    "location" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "quantity" INTEGER NOT NULL,
    "counted" INTEGER,
    "recorded" INTEGER,
    "reason" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ADJUSTMENT',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "userId" UUID NOT NULL,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_jacks" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "asset" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL DEFAULT 'Manual',
    "brand" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "capacity" INTEGER NOT NULL DEFAULT 2000,
    "location" TEXT NOT NULL,
    "responsible" TEXT NOT NULL DEFAULT '',
    "condition" TEXT NOT NULL DEFAULT 'Bom',
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "maintenanceDue" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_jacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pallet_jack_movements" (
    "id" UUID NOT NULL,
    "jackId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "responsible" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "checklist" JSONB NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pallet_jack_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_requests" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "counterpartyId" UUID NOT NULL,
    "obligationIds" JSONB NOT NULL,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "responsible" TEXT NOT NULL,
    "nextDate" TIMESTAMP(3),
    "expectedDate" TIMESTAMP(3),
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_history" (
    "id" UUID NOT NULL,
    "collectionId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "filename" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "sheet" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "errors" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "mode" TEXT NOT NULL,
    "cutoff" TIMESTAMP(3),
    "imported" INTEGER NOT NULL DEFAULT 0,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committedAt" TIMESTAMP(3),

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "branchId" UUID,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "recordId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "justification" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "operational_sequences" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "operational_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "key" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "branches_code_key" ON "branches"("code");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_tokenHash_key" ON "password_reset_tokens"("tokenHash");

-- CreateIndex
CREATE INDEX "drivers_branchId_name_idx" ON "drivers"("branchId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_plate_key" ON "vehicles"("plate");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_types_code_key" ON "pallet_types"("code");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_stock_locations_branchId_palletTypeId_location_key" ON "pallet_stock_locations"("branchId", "palletTypeId", "location");

-- CreateIndex
CREATE INDEX "stock_movements_branchId_createdAt_idx" ON "stock_movements"("branchId", "createdAt");

-- CreateIndex
CREATE INDEX "stock_movements_operationId_idx" ON "stock_movements"("operationId");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_dispatches_code_key" ON "pallet_dispatches"("code");

-- CreateIndex
CREATE INDEX "pallet_dispatches_branchId_date_idx" ON "pallet_dispatches"("branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_transfers_code_key" ON "pallet_transfers"("code");

-- CreateIndex
CREATE INDEX "pallet_transfers_destinationId_status_idx" ON "pallet_transfers"("destinationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_transfers_originId_rps_key" ON "pallet_transfers"("originId", "rps");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_transfer_items_transferId_palletTypeId_key" ON "pallet_transfer_items"("transferId", "palletTypeId");

-- CreateIndex
CREATE INDEX "transfer_discrepancies_branchId_status_idx" ON "transfer_discrepancies"("branchId", "status");

-- CreateIndex
CREATE INDEX "pallet_obligations_branchId_counterpartyId_status_idx" ON "pallet_obligations"("branchId", "counterpartyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_obligations_kind_itemId_key" ON "pallet_obligations"("kind", "itemId");

-- CreateIndex
CREATE INDEX "pallet_obligation_movements_branchId_createdAt_idx" ON "pallet_obligation_movements"("branchId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_returns_code_key" ON "pallet_returns"("code");

-- CreateIndex
CREATE INDEX "pallet_returns_branchId_date_idx" ON "pallet_returns"("branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_returns_counterpartyId_rps_kind_key" ON "pallet_returns"("counterpartyId", "rps", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_return_allocations_returnId_obligationId_key" ON "pallet_return_allocations"("returnId", "obligationId");

-- CreateIndex
CREATE INDEX "stock_adjustments_branchId_status_idx" ON "stock_adjustments"("branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "pallet_jacks_code_key" ON "pallet_jacks"("code");

-- CreateIndex
CREATE INDEX "collection_requests_branchId_status_idx" ON "collection_requests"("branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_userId_key_key" ON "notifications"("userId", "key");

-- CreateIndex
CREATE INDEX "attachments_branchId_documentId_idx" ON "attachments"("branchId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "import_batches_branchId_hash_sheet_target_key" ON "import_batches"("branchId", "hash", "sheet", "target");

-- CreateIndex
CREATE INDEX "audit_logs_branchId_createdAt_idx" ON "audit_logs"("branchId", "createdAt");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_stock_locations" ADD CONSTRAINT "pallet_stock_locations_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_stock_locations" ADD CONSTRAINT "pallet_stock_locations_palletTypeId_fkey" FOREIGN KEY ("palletTypeId") REFERENCES "pallet_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_dispatches" ADD CONSTRAINT "pallet_dispatches_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "drivers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_dispatches" ADD CONSTRAINT "pallet_dispatches_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_dispatch_items" ADD CONSTRAINT "pallet_dispatch_items_dispatchId_fkey" FOREIGN KEY ("dispatchId") REFERENCES "pallet_dispatches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_dispatch_items" ADD CONSTRAINT "pallet_dispatch_items_palletTypeId_fkey" FOREIGN KEY ("palletTypeId") REFERENCES "pallet_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_transfer_items" ADD CONSTRAINT "pallet_transfer_items_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "pallet_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_transfer_items" ADD CONSTRAINT "pallet_transfer_items_palletTypeId_fkey" FOREIGN KEY ("palletTypeId") REFERENCES "pallet_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_receipts" ADD CONSTRAINT "transfer_receipts_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "pallet_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_obligations" ADD CONSTRAINT "pallet_obligations_palletTypeId_fkey" FOREIGN KEY ("palletTypeId") REFERENCES "pallet_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_obligation_movements" ADD CONSTRAINT "pallet_obligation_movements_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "pallet_obligations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_return_allocations" ADD CONSTRAINT "pallet_return_allocations_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "pallet_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_return_allocations" ADD CONSTRAINT "pallet_return_allocations_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "pallet_obligations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pallet_jack_movements" ADD CONSTRAINT "pallet_jack_movements_jackId_fkey" FOREIGN KEY ("jackId") REFERENCES "pallet_jacks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_history" ADD CONSTRAINT "collection_history_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "collection_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
