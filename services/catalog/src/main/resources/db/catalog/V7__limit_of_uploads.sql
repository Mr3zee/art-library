-- The limit of new covers for each day counts these times.
ALTER TABLE cover_upload ADD COLUMN uploaded_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX cover_upload_uploaded_at ON cover_upload (account_id, uploaded_at);
