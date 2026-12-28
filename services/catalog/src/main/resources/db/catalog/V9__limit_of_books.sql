-- The limit of new records for each day counts the books by hand too.
DROP INDEX edition_created_by_account_id;
CREATE INDEX edition_created_by_account_id ON edition (created_by_account_id, created_at) WHERE created_by_account_id IS NOT NULL;
