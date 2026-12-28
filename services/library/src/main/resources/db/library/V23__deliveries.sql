-- The lists of new things that wait until the user gives each thing its place. Only the owner sees them. The filter for friends must not use these tables.

-- One list. It goes away with its last line.
CREATE TABLE delivery (
    id         uuid PRIMARY KEY,
    account_id uuid        NOT NULL,
    wing       text        NOT NULL,
    -- The client chooses it. So a second try of the same call finds the list of the first one.
    key        text        NOT NULL CHECK (key ~ '^[A-Za-z0-9_-]{1,64}$'),
    -- The order of the lists. "Later" gives a list the largest number.
    turn       bigint      NOT NULL CHECK (turn >= 0),
    -- True after the first search. It never goes back to false.
    ready      boolean     NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL,
    FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE,
    UNIQUE (account_id, wing, key),
    UNIQUE (account_id, wing, turn)
);

CREATE TABLE delivery_line (
    id          uuid PRIMARY KEY,
    delivery_id uuid    NOT NULL REFERENCES delivery ON DELETE CASCADE,
    -- The place in the list. A line that goes away leaves a gap.
    position    integer NOT NULL CHECK (position >= 0),
    -- What the user wrote.
    text        text    NOT NULL CHECK (char_length(text) BETWEEN 1 AND 40),
    state       text    NOT NULL CHECK (state IN ('OPEN', 'FOUND', 'NOT_FOUND', 'NOT_AVAILABLE', 'STOPPED', 'TWICE', 'TAKEN')),
    kind        text CHECK (kind IN ('BOOK', 'FILM', 'SERIES', 'GAME')),
    -- The ID in the catalog.
    record_id   uuid,
    -- The item that "All to" made of the line, until the way back ends. The service deletes the line before it deletes or changes the item.
    item_id     uuid UNIQUE REFERENCES item DEFERRABLE INITIALLY DEFERRED,
    UNIQUE (delivery_id, position),
    CONSTRAINT delivery_line_record CHECK (
        (record_id IS NOT NULL) = (state IN ('FOUND', 'TWICE', 'TAKEN')) AND (record_id IS NULL) = (kind IS NULL)
    ),
    CONSTRAINT delivery_line_item CHECK ((item_id IS NOT NULL) = (state = 'TAKEN'))
);
CREATE INDEX delivery_line_record_id ON delivery_line (record_id);
