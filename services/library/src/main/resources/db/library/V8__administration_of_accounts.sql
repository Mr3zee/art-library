ALTER TABLE account
    -- True: an administrator turned the account off. It has no session, and nobody can sign in or visit it.
    ADD COLUMN is_off                boolean NOT NULL DEFAULT false,
    -- The last use of a password link. NULL: none, or the user put the letter about it away.
    ADD COLUMN password_link_used_at timestamptz,
    -- The same time, but it stays after the letter: a person who used the link for another user can't hide it.
    ADD COLUMN last_password_link_use_at timestamptz;

-- The administrator of the invite. NULL: the invite is older than this column.
ALTER TABLE invite ADD COLUMN created_by uuid REFERENCES account ON DELETE CASCADE;

-- The open links for a new password, at most one for an account. The use of a link, a change of the password, and "off"
-- delete it.
CREATE TABLE password_link (
    account_id uuid PRIMARY KEY REFERENCES account ON DELETE CASCADE,
    code_hash  bytea       NOT NULL UNIQUE CHECK (octet_length(code_hash) = 32),
    expires_at timestamptz NOT NULL
);

-- The account is gone, and the other services still have data of it.
CREATE TABLE account_deletion (
    account_id uuid PRIMARY KEY,
    user_name  text   NOT NULL,
    sequence   bigint NOT NULL GENERATED ALWAYS AS IDENTITY
);

-- The names of all deleted accounts, as SHA-256 hashes. No new account gets such a name, because friends on other instances trust it.
CREATE TABLE reserved_user_name (
    name_hash bytea PRIMARY KEY CHECK (octet_length(name_hash) = 32)
);
