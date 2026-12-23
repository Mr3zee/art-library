-- A call that started before the deletion of its account must not store anything after it. The service deletes a row after 1 day.
CREATE TABLE deleted_account (
    account_id uuid PRIMARY KEY,
    deleted_at timestamptz NOT NULL
);

-- `library` doesn't know a deleted account any more, and the message about the end of a friendship still needs its name.
-- NULL: the account exists.
ALTER TABLE outbox ADD COLUMN sender_user_name text;

-- The records of the other accounts about one account.
CREATE INDEX friendship_friend ON friendship (friend_user_name) WHERE friend_domain IS NULL;
