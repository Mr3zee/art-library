-- Who uploaded a cover. A deletion of the account needs it for the covers without an edition. A cover from a source has no row.
CREATE TABLE cover_upload (
    account_id text NOT NULL,
    cover_key  text NOT NULL REFERENCES cover (key) ON DELETE CASCADE,
    PRIMARY KEY (account_id, cover_key)
);
CREATE INDEX cover_upload_cover_key ON cover_upload (cover_key);
-- An older upload without an edition stays without an account.
INSERT INTO cover_upload (account_id, cover_key)
SELECT DISTINCT created_by_account_id, cover_key FROM edition WHERE created_by_account_id IS NOT NULL AND cover_key IS NOT NULL;

-- A call of the account that started before the deletion must not store anything after it. The service deletes a row after 1 day.
CREATE TABLE deleted_account (
    account_id text PRIMARY KEY,
    deleted_at timestamptz NOT NULL
);

-- For the search of the editions of an account, and for the checks of the foreign keys at a deletion.
CREATE INDEX edition_created_by_account_id ON edition (created_by_account_id) WHERE created_by_account_id IS NOT NULL;
CREATE INDEX edition_cover_key ON edition (cover_key);
CREATE INDEX edition_isbn_edition_id ON edition_isbn (edition_id);
CREATE INDEX edition_alias_edition_id ON edition_alias (edition_id);
