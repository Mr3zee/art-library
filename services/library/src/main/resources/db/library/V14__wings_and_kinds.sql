-- A wing is a room of the library: its shelves, its cart, its crate, its own statuses, and its counters. A row exists when the owner opened the room.
CREATE TABLE wing_state (
    account_id      uuid    NOT NULL REFERENCES account ON DELETE CASCADE,
    wing            text    NOT NULL CHECK (wing IN ('BOOKS', 'VIDEO', 'GAMES')),
    -- The order of the rooms: 0, 1, 2.
    position        integer NOT NULL CHECK (position >= 0),
    -- It increases with each change of the wing.
    revision        bigint  NOT NULL DEFAULT 0 CHECK (revision >= 0),
    -- It increases with each change of the wing that a friend can possibly see, of the switches, of the display name, and of the order of the rooms.
    sharing_counter bigint  NOT NULL DEFAULT 0 CHECK (sharing_counter >= 0),
    -- The answer to "Can your friends see this room?". NULL: nobody asked the owner yet. Only true shows the room.
    is_shared       boolean,
    PRIMARY KEY (account_id, wing),
    CONSTRAINT wing_state_order UNIQUE (account_id, position) DEFERRABLE INITIALLY DEFERRED
);

-- Until now, each library had only books, and friends saw it.
INSERT INTO wing_state (account_id, wing, position, revision, sharing_counter, is_shared)
    SELECT id, 'BOOKS', 0, revision, sharing_counter, true FROM account;
ALTER TABLE account DROP COLUMN revision, DROP COLUMN sharing_counter;

-- Each foreign key below has the wing. So the database rejects a film on a shelf for books, and a row in a wing that isn't open.
ALTER TABLE item
    DROP CONSTRAINT item_account_id_fkey,
    DROP CONSTRAINT item_account_id_shelf_id_fkey,
    DROP CONSTRAINT item_account_id_custom_status_id_fkey,
    DROP CONSTRAINT item_account_id_crated_from_shelf_id_fkey,
    DROP CONSTRAINT item_account_id_edition_id_key,
    DROP CONSTRAINT item_place_key;

ALTER TABLE shelf
    ADD COLUMN wing text NOT NULL DEFAULT 'BOOKS',
    DROP CONSTRAINT shelf_account_id_fkey,
    DROP CONSTRAINT shelf_account_id_id_key,
    DROP CONSTRAINT shelf_account_id_position_key,
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE,
    ADD UNIQUE (account_id, wing, id),
    ADD UNIQUE (account_id, wing, position) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE shelf ALTER COLUMN wing DROP DEFAULT;

ALTER TABLE custom_status
    ADD COLUMN wing text NOT NULL DEFAULT 'BOOKS',
    DROP CONSTRAINT custom_status_account_id_fkey,
    DROP CONSTRAINT custom_status_account_id_id_key,
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE,
    ADD UNIQUE (account_id, wing, id);
ALTER TABLE custom_status ALTER COLUMN wing DROP DEFAULT;

ALTER TABLE old_shelf
    ADD COLUMN wing text NOT NULL DEFAULT 'BOOKS',
    DROP CONSTRAINT old_shelf_account_id_fkey,
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE;
ALTER TABLE old_shelf ALTER COLUMN wing DROP DEFAULT;

ALTER TABLE cut_status
    ADD COLUMN wing text NOT NULL DEFAULT 'BOOKS',
    DROP CONSTRAINT cut_status_account_id_fkey,
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE;
ALTER TABLE cut_status ALTER COLUMN wing DROP DEFAULT;

-- The ID in the catalog: of an edition for a book, and of a film, a show, or a game for the other kinds.
ALTER TABLE item RENAME COLUMN edition_id TO record_id;
ALTER TABLE item
    ADD COLUMN kind text NOT NULL DEFAULT 'BOOK' CHECK (kind IN ('BOOK', 'FILM', 'SERIES', 'GAME')),
    -- No generated column: a foreign key with ON DELETE SET NULL can't have one.
    ADD COLUMN wing text NOT NULL DEFAULT 'BOOKS',
    -- NULL: the item stands. Items beside each other with the same value lie in one stack, and the first one is at the bottom.
    ADD COLUMN stack_id uuid;
ALTER TABLE item
    ALTER COLUMN kind DROP DEFAULT,
    ALTER COLUMN wing DROP DEFAULT,
    ADD CONSTRAINT item_wing_of_kind
        CHECK (wing = CASE kind WHEN 'BOOK' THEN 'BOOKS' WHEN 'GAME' THEN 'GAMES' ELSE 'VIDEO' END),
    ADD CONSTRAINT item_format_of_book CHECK (format IS NULL OR kind = 'BOOK'),
    ADD CONSTRAINT item_record_key UNIQUE (account_id, kind, record_id),
    -- The target of the foreign keys of the tables that have facts for one kind only.
    ADD CONSTRAINT item_id_kind UNIQUE (id, kind),
    ADD CONSTRAINT item_place_key
        UNIQUE NULLS NOT DISTINCT (account_id, wing, shelf_id, crated, position) DEFERRABLE INITIALLY DEFERRED,
    ADD FOREIGN KEY (account_id, wing) REFERENCES wing_state ON DELETE CASCADE,
    ADD FOREIGN KEY (account_id, wing, shelf_id) REFERENCES shelf (account_id, wing, id),
    ADD FOREIGN KEY (account_id, wing, custom_status_id) REFERENCES custom_status (account_id, wing, id),
    ADD FOREIGN KEY (account_id, wing, crated_from_shelf_id)
        REFERENCES shelf (account_id, wing, id) ON DELETE SET NULL (crated_from_shelf_id);
