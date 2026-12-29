-- The last time when this administrator shut the ledger with all accounts. An account that is newer has the mark "new" for them. NULL: never.
ALTER TABLE account ADD COLUMN accounts_seen_at timestamptz;
