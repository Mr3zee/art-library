CREATE TABLE account (
    id            uuid PRIMARY KEY,
    user_name     text        NOT NULL UNIQUE,
    display_name  text        NOT NULL,
    password_hash text        NOT NULL,
    role          text        NOT NULL CHECK (role IN ('MEMBER', 'ADMINISTRATOR')),
    -- The revision of the library. A change of the library locks this row.
    revision      bigint      NOT NULL DEFAULT 0 CHECK (revision >= 0),
    created_at    timestamptz NOT NULL
);

CREATE TABLE session (
    token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
    account_id uuid        NOT NULL REFERENCES account ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX session_account ON session (account_id);
CREATE INDEX session_expiry ON session (expires_at);

-- A registration deletes the invite that it uses.
CREATE TABLE invite (
    code_hash  bytea PRIMARY KEY CHECK (octet_length(code_hash) = 32),
    expires_at timestamptz NOT NULL
);
CREATE INDEX invite_expiry ON invite (expires_at);

-- The positions of a list are 0, 1, 2, and so on. The unique constraints of the positions are deferred,
-- because a change of the order has equal positions until its last statement.
CREATE TABLE shelf (
    id         uuid PRIMARY KEY,
    account_id uuid    NOT NULL REFERENCES account ON DELETE CASCADE,
    name       text    NOT NULL,
    position   integer NOT NULL CHECK (position >= 0),
    -- The target of the foreign key of `item`, so that an item can't be on a shelf of another account.
    UNIQUE (account_id, id),
    UNIQUE (account_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE custom_status (
    id         uuid PRIMARY KEY,
    account_id uuid   NOT NULL REFERENCES account ON DELETE CASCADE,
    name       text   NOT NULL,
    color      text   NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
    -- The order of creation.
    sequence   bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    UNIQUE (account_id, id)
);

CREATE TABLE item (
    id               uuid PRIMARY KEY,
    account_id       uuid        NOT NULL REFERENCES account ON DELETE CASCADE,
    -- The ID of the edition in the catalog.
    edition_id       uuid        NOT NULL,
    -- NULL: the item is on the cart.
    shelf_id         uuid,
    position         integer     NOT NULL CHECK (position >= 0),
    built_in_status  text CHECK (built_in_status IN ('UNREAD', 'READING', 'READ', 'POSTPONED', 'DROPPED')),
    custom_status_id uuid,
    format           text CHECK (format IN ('PAPER', 'EBOOK', 'AUDIOBOOK')),
    added_at         timestamptz NOT NULL,
    UNIQUE (account_id, edition_id),
    UNIQUE NULLS NOT DISTINCT (account_id, shelf_id, position) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (account_id, shelf_id) REFERENCES shelf (account_id, id),
    FOREIGN KEY (account_id, custom_status_id) REFERENCES custom_status (account_id, id),
    CONSTRAINT item_status_on_shelf_only
        CHECK (num_nonnulls(built_in_status, custom_status_id) = CASE WHEN shelf_id IS NULL THEN 0 ELSE 1 END)
);

CREATE TABLE read (
    id       uuid PRIMARY KEY,
    item_id  uuid             NOT NULL REFERENCES item ON DELETE CASCADE,
    -- 2015, 2015-03, or 2015-03-14. The byte order of the texts is the order of the dates.
    date     text COLLATE "C" NOT NULL CHECK (date ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$'),
    rating   smallint CHECK (rating BETWEEN 1 AND 10),
    review   text CHECK (review <> ''),
    -- The order of creation.
    sequence bigint           NOT NULL GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX read_order ON read (item_id, date DESC, sequence DESC);
