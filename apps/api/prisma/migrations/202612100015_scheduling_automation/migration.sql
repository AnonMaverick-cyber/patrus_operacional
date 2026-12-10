CREATE TABLE ssa_scheduling_automation (
  branch_id uuid NOT NULL REFERENCES branches(id),
  kind text NOT NULL CHECK (kind IN ('changed','client','user')),
  name text NOT NULL, description text NOT NULL,
  enabled boolean NOT NULL, priority text NOT NULL CHECK (priority IN ('normal','alta')),
  reviewer uuid REFERENCES users(id), revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY (branch_id, kind),
  CHECK (kind = 'changed' OR reviewer IS NOT NULL)
);

CREATE TABLE ssa_scheduling_automation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id uuid NOT NULL, kind text NOT NULL,
  event_key text NOT NULL, document_id uuid NOT NULL,
  recipient uuid NOT NULL REFERENCES users(id),
  rule_name text NOT NULL, revision integer NOT NULL, priority text NOT NULL,
  detail text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  delivered_at timestamptz, read_at timestamptz,
  FOREIGN KEY (branch_id, kind) REFERENCES ssa_scheduling_automation(branch_id, kind),
  UNIQUE (branch_id, kind, event_key)
);
CREATE INDEX ssa_auto_inbox ON ssa_scheduling_automation_events (branch_id, recipient, id DESC);
CREATE INDEX ssa_auto_pending ON ssa_scheduling_automation_events (branch_id) WHERE delivered_at IS NULL;

-- Capture the owner at the instant the imported content changes, including
-- multiple versions published between consecutive job ticks.
CREATE FUNCTION ssa_scheduling_capture_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO ssa_scheduling_automation_events
    (branch_id,kind,event_key,document_id,recipient,rule_name,revision,priority,detail)
  SELECT NEW.branch_id,r.kind,NEW.id::text || ':' || NEW.version,NEW.id,w.owner_id,
    r.name,r.revision,r.priority,'Documento ' || coalesce(nullif(NEW.data->>'E',''),NEW.id::text) || ' · versão ' || NEW.version
  FROM ssa_scheduling_automation r JOIN ssa_scheduling_work w ON w.branch_id=r.branch_id
  WHERE r.branch_id=NEW.branch_id AND r.kind='changed' AND r.enabled AND w.document_id=NEW.id
    AND w.owner_id IS NOT NULL AND NOT EXISTS (SELECT FROM ssa_scheduling_status s
      WHERE s.branch_id=w.branch_id AND s.key=w.status AND s.terminal)
  ON CONFLICT (branch_id,kind,event_key) DO NOTHING;
  RETURN NULL;
END;
$$;
CREATE TRIGGER ssa_scheduling_content_changed AFTER UPDATE OF data,extra ON logistics_documents
FOR EACH ROW WHEN (NEW.active AND NOT NEW.historical_only AND NOT NEW.missing AND
  (OLD.data IS DISTINCT FROM NEW.data OR OLD.extra IS DISTINCT FROM NEW.extra))
EXECUTE FUNCTION ssa_scheduling_capture_change();
