BEGIN;
CREATE TABLE ssa_scheduling_status (
  branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  terminal boolean NOT NULL DEFAULT false,
  initial boolean NOT NULL DEFAULT true,
  justification boolean NOT NULL DEFAULT false,
  color text NOT NULL DEFAULT '#52647a',
  position integer NOT NULL DEFAULT 0,
  origins text[] NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY (branch_id, key)
);
CREATE UNIQUE INDEX ssa_scheduling_status_label ON ssa_scheduling_status(branch_id, lower(label));

CREATE FUNCTION ssa_seed_scheduling_status(branch uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO ssa_scheduling_status(branch_id,key,label,terminal,position)
  SELECT branch, name, name, name='Resolvido', idx
  FROM unnest(ARRAY['Pendente','Em análise','Resolvido','Sobra','Não localizado']) WITH ORDINALITY s(name,idx)
$$;
CREATE FUNCTION ssa_new_branch_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ssa_seed_scheduling_status(NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER ssa_new_branch_status AFTER INSERT ON branches FOR EACH ROW EXECUTE FUNCTION ssa_new_branch_status();
SELECT ssa_seed_scheduling_status(id) FROM branches;
ALTER TABLE ssa_scheduling_work DROP CONSTRAINT ssa_scheduling_work_status_check,
  ADD FOREIGN KEY (branch_id,status) REFERENCES ssa_scheduling_status(branch_id,key);
COMMIT;
