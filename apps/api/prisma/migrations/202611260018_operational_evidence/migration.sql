BEGIN;
CREATE TABLE ssa_unload_baselines (
  branch_id uuid NOT NULL REFERENCES branches,
  trip text NOT NULL,
  batch_id uuid NOT NULL REFERENCES data_import_batches,
  reference_at timestamptz NOT NULL,
  composition jsonb NOT NULL,
  PRIMARY KEY(branch_id,trip,batch_id)
);
CREATE TABLE ssa_unload_baseline_documents (
  branch_id uuid NOT NULL,trip text NOT NULL,baseline_id uuid NOT NULL,
  document_id uuid NOT NULL REFERENCES logistics_documents,
  volumes integer NOT NULL CHECK(volumes>=0),
  PRIMARY KEY(branch_id,trip,baseline_id,document_id),
  FOREIGN KEY(branch_id,trip,baseline_id) REFERENCES ssa_unload_baselines(branch_id,trip,batch_id)
);
CREATE TABLE ssa_unload_progress (
  branch_id uuid NOT NULL,trip text NOT NULL,baseline_id uuid NOT NULL,
  batch_id uuid NOT NULL REFERENCES data_import_batches,
  reference_at timestamptz NOT NULL,
  initial bigint NOT NULL,conciliated bigint NOT NULL,remaining bigint NOT NULL,
  transferred bigint NOT NULL,unknown bigint NOT NULL,discrepancies integer NOT NULL,
  PRIMARY KEY(branch_id,trip,baseline_id,batch_id),
  FOREIGN KEY(branch_id,trip,baseline_id) REFERENCES ssa_unload_baselines(branch_id,trip,batch_id)
);
CREATE INDEX ssa_unload_progress_latest ON ssa_unload_progress(branch_id,trip,reference_at DESC);
CREATE VIEW ssa_unload_progress_current AS
 SELECT DISTINCT ON(p.branch_id,p.trip) p.*,b.composition,b.reference_at initial_at
 FROM ssa_unload_progress p JOIN ssa_unload_baselines b ON (b.branch_id,b.trip,b.batch_id)=(p.branch_id,p.trip,p.baseline_id)
 JOIN data_import_batches baseline ON baseline.id=p.baseline_id AND baseline.status='PUBLISHED'
 JOIN data_import_batches observed ON observed.id=p.batch_id AND observed.status='PUBLISHED'
 ORDER BY p.branch_id,p.trip,p.reference_at DESC,observed.published_at DESC,p.batch_id;

CREATE VIEW ssa_reconciliation_queue AS
 SELECT d.id,d.branch_id,d.reference_at,d.data->>'E' document,trim(d.data->>'BB') trip,
   CASE WHEN d.missing THEN 'Ausente em extração completa' ELSE 'Sem observação operacional recente' END reason
 FROM logistics_documents d WHERE d.active AND nullif(d.data->>'Y','') IS NULL
 AND (d.missing OR (NOT d.historical_only AND d.reference_at<now()-interval '30 days'));

CREATE VIEW ssa_shipping_facts AS
 SELECT d.id,d.branch_id,d.reference_at,trim(data->>'BB') trip,data->>'AD' source_status,
   data->>'AE' current_branch,data->>'U' delivery_branch,
   (data->>'AI')::int expected_volumes,
   CASE
    WHEN nullif(data->>'Y','') IS NOT NULL THEN 'delivered'
    WHEN data->>'AD'='Em Transferência' THEN 'interbranch_in_transit'
    WHEN data->>'AD'='Em Distribuição' THEN 'distribution_in_progress'
    WHEN data->>'AD'='Distribuído' THEN 'distributed'
    WHEN data->>'AD'='Aguardando Distribuição' THEN 'awaiting_distribution'
   END phase
 FROM logistics_documents d WHERE d.active AND NOT d.missing AND NOT d.historical_only;
COMMIT;
