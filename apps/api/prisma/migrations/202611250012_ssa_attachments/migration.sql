CREATE TABLE ssa_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),branch_id uuid NOT NULL REFERENCES branches,
 document_id uuid REFERENCES logistics_documents,appointment_id uuid REFERENCES ssa_appointments,trip text,
 filename text NOT NULL,storage_key uuid NOT NULL UNIQUE,mime text NOT NULL,size integer NOT NULL CHECK(size>0),
 sha256 text NOT NULL,user_id uuid NOT NULL REFERENCES users,created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(document_id,appointment_id,trip)=1),
 FOREIGN KEY(branch_id,trip) REFERENCES ssa_unloading(branch_id,trip)
);
CREATE INDEX ssa_attachment_document ON ssa_attachments(branch_id,document_id);
CREATE INDEX ssa_attachment_appointment ON ssa_attachments(branch_id,appointment_id);
CREATE INDEX ssa_attachment_trip ON ssa_attachments(branch_id,trip);
