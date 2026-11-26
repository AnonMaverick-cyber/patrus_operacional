-- Database-level safeguards also protect writes made outside the API.
ALTER TABLE pallet_stock_locations ADD CONSTRAINT stock_nonnegative CHECK (quantity >= 0);
ALTER TABLE pallet_dispatch_items ADD CONSTRAINT dispatch_quantity_positive CHECK (quantity > 0);
ALTER TABLE pallet_transfer_items ADD CONSTRAINT transfer_quantity_positive CHECK (quantity > 0 AND received >= 0 AND received <= quantity);
ALTER TABLE pallet_obligations ADD CONSTRAINT obligation_quantities CHECK (original > 0 AND confirmed >= 0 AND settled >= 0 AND awaiting >= 0 AND settled <= confirmed AND confirmed + awaiting <= original);
ALTER TABLE pallet_return_allocations ADD CONSTRAINT return_quantities CHECK (good >= 0 AND damaged >= 0 AND good + damaged > 0 AND settled >= 0 AND settled <= good + damaged);
ALTER TABLE pallet_transfers ADD CONSTRAINT different_branches CHECK ("originId" <> "destinationId");
ALTER TABLE pallet_jacks ADD CONSTRAINT positive_capacity CHECK (capacity > 0);
ALTER TABLE pallet_types ADD CONSTRAINT nonnegative_minimum CHECK (minimum >= 0);

ALTER TABLE pallet_dispatches ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE pallet_dispatches ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE pallet_transfers ADD FOREIGN KEY ("originId") REFERENCES branches(id);
ALTER TABLE pallet_transfers ADD FOREIGN KEY ("destinationId") REFERENCES branches(id);
ALTER TABLE pallet_transfers ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE pallet_returns ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE pallet_returns ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE pallet_obligations ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE pallet_obligation_movements ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE pallet_obligation_movements ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE stock_movements ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE stock_movements ADD FOREIGN KEY ("palletTypeId") REFERENCES pallet_types(id);
ALTER TABLE stock_movements ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE stock_adjustments ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE stock_adjustments ADD FOREIGN KEY ("palletTypeId") REFERENCES pallet_types(id);
ALTER TABLE stock_adjustments ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE stock_adjustments ALTER COLUMN "approvedBy" TYPE uuid USING "approvedBy"::uuid;
ALTER TABLE stock_adjustments ADD FOREIGN KEY ("approvedBy") REFERENCES users(id);
ALTER TABLE transfer_discrepancies ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE transfer_discrepancies ADD FOREIGN KEY ("transferId") REFERENCES pallet_transfers(id);
ALTER TABLE transfer_discrepancies ADD FOREIGN KEY ("palletTypeId") REFERENCES pallet_types(id);
ALTER TABLE transfer_receipts ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE pallet_jacks ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE pallet_jack_movements ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE collection_requests ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE collection_requests ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE attachments ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE attachments ADD FOREIGN KEY ("userId") REFERENCES users(id);
ALTER TABLE import_batches ADD FOREIGN KEY ("branchId") REFERENCES branches(id);
ALTER TABLE import_batches ADD FOREIGN KEY ("userId") REFERENCES users(id);

-- The application account cannot rewrite audit or ledger history through SQL.
CREATE FUNCTION reject_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable history: append a compensating movement instead';
END;
$$;
CREATE TRIGGER protect_audit BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
CREATE TRIGGER protect_stock_ledger BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
CREATE TRIGGER protect_obligation_ledger BEFORE UPDATE OR DELETE ON pallet_obligation_movements FOR EACH ROW EXECUTE FUNCTION reject_history_mutation();
