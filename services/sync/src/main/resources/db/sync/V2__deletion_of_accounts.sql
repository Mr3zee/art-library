-- A call that started before the deletion of its account must not store anything after it. The service deletes a row after 1 day.
CREATE TABLE deleted_account (
    account_id uuid PRIMARY KEY,
    deleted_at timestamptz NOT NULL
);
