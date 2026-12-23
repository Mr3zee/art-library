-- The client chooses the key, so that a second start with the same key finds the job.
ALTER TABLE isbn_batch ADD COLUMN client_key text;

CREATE UNIQUE INDEX isbn_batch_client_key ON isbn_batch (account_id, client_key);

-- Each change that a client can see gets a new version: of the state, and of the cover of the edition.
CREATE SEQUENCE isbn_batch_item_version;

ALTER TABLE isbn_batch_item ADD COLUMN version bigint NOT NULL DEFAULT nextval('isbn_batch_item_version');

CREATE INDEX isbn_batch_item_edition_id ON isbn_batch_item (edition_id);
