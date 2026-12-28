-- The letters that the reader of an account opened. The apps make the IDs, and this service doesn't know what they mean. Only the owner sees them.
CREATE TABLE opened_letter (
    account_id uuid        NOT NULL REFERENCES account ON DELETE CASCADE,
    letter_id  text        NOT NULL CHECK (letter_id ~ '^[A-Za-z0-9:.-]{1,100}$'),
    opened_at  timestamptz NOT NULL,
    PRIMARY KEY (account_id, letter_id)
);
