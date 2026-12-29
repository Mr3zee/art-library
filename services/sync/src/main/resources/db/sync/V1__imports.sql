-- The imports from other book services. Everything here is private data of one account. No other instance and no friend can get it.
-- `library` has the accounts. This database has only their IDs.

-- One service of one account: a series of files.
CREATE TABLE source (
    id         uuid PRIMARY KEY,
    account_id uuid NOT NULL,
    kind       text NOT NULL CHECK (kind IN ('GOODREADS')),
    UNIQUE (account_id, kind)
);

-- The journal: one row for each file. The service doesn't keep the file.
CREATE TABLE run (
    id                uuid PRIMARY KEY,
    source_id         uuid        NOT NULL REFERENCES source ON DELETE CASCADE,
    -- The order of the runs, from 0.
    sequence          integer     NOT NULL CHECK (sequence >= 0),
    started_at        timestamptz NOT NULL,
    ended_at          timestamptz NOT NULL,
    -- SHA-256 of the file.
    file_hash         text        NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}$'),
    result            text        NOT NULL CHECK (result IN ('COMPLETE', 'SAME_FILE')),
    is_encoding_guess boolean     NOT NULL,
    UNIQUE (source_id, sequence)
);

-- The rows of the file that the parser can't read.
CREATE TABLE run_skipped_row (
    run_id     uuid    NOT NULL REFERENCES run ON DELETE CASCADE,
    position   integer NOT NULL CHECK (position >= 0),
    -- The number that a spreadsheet shows.
    row_number integer NOT NULL CHECK (row_number > 0),
    problem    text    NOT NULL CHECK (problem IN ('OPEN_QUOTE', 'FIELD_TOO_LONG', 'WRONG_COLUMN_COUNT', 'NO_ID', 'ID_TWICE')),
    PRIMARY KEY (run_id, position)
);

-- One book at the source.
CREATE TABLE entry (
    id          uuid PRIMARY KEY,
    source_id   uuid    NOT NULL REFERENCES source ON DELETE CASCADE,
    -- The ID at the source. The unique key stops a second copy of the book.
    source_key  text    NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 200),
    -- The order of the entries, from 0.
    sequence    integer NOT NULL CHECK (sequence >= 0),
    state       text    NOT NULL CHECK (state IN ('MATCHING', 'IN_CRATE', 'PLACED', 'LEFT_OUT', 'REMOVED_HERE')),
    -- The place in a delivery of `library`. The key is there before the delivery exists.
    load_key    text,
    delivery_id uuid,
    line_id     uuid,
    UNIQUE (source_id, source_key),
    CONSTRAINT entry_load CHECK ((delivery_id IS NULL) = (line_id IS NULL) AND (delivery_id IS NULL OR load_key IS NOT NULL))
);

-- What a run says about an entry.
CREATE TABLE run_entry (
    run_id   uuid    NOT NULL REFERENCES run ON DELETE CASCADE,
    entry_id uuid    NOT NULL REFERENCES entry ON DELETE CASCADE,
    -- The order in the file, from 0.
    position integer NOT NULL CHECK (position >= 0),
    change   text    NOT NULL CHECK (change IN ('NEW', 'CHANGED', 'EQUAL')),
    PRIMARY KEY (run_id, entry_id)
);
CREATE INDEX run_entry_entry ON run_entry (entry_id);

-- All that the source knows about a book. The comments say what is private also for a book in the room.
CREATE TABLE entry_facts (
    entry_id                uuid    NOT NULL REFERENCES entry ON DELETE CASCADE,
    -- False: the values that the user has, or can have, in the room. True: newer values that the user didn't answer yet.
    is_new                  boolean NOT NULL,
    title                   text    NOT NULL,
    authors                 text[]  NOT NULL,
    publisher               text,
    pages                   integer,
    year                    integer,
    original_year           integer,
    binding                 text,
    isbn13                  text CHECK (isbn13 ~ '^[0-9]{13}$'),
    place                   text    NOT NULL CHECK (place IN ('CART', 'SHELF')),
    status                  text CHECK (status IN ('NOT_STARTED', 'IN_PROGRESS', 'FINISHED', 'DROPPED', 'POSTPONED')),
    status_group            text,
    format                  text CHECK (format IN ('PAPER', 'EBOOK', 'AUDIOBOOK')),
    opinion_rating_quarters integer CHECK (opinion_rating_quarters BETWEEN 4 AND 40),
    opinion_review          text,
    -- Only the owner ever sees them.
    private_notes           text,
    read_count              integer,
    marks                   text[]  NOT NULL,
    -- The texts of the source for the values that the import converts.
    original_isbn10         text    NOT NULL,
    original_isbn13         text    NOT NULL,
    original_stars          text    NOT NULL,
    original_date_read      text    NOT NULL,
    original_shelf          text    NOT NULL,
    PRIMARY KEY (entry_id, is_new)
);

CREATE TABLE entry_read (
    entry_id        uuid    NOT NULL,
    is_new          boolean NOT NULL,
    -- 0 is the latest read.
    position        integer NOT NULL CHECK (position >= 0),
    -- The date at the source, or an empty text.
    source_key      text    NOT NULL,
    -- `2015`, `2015-03`, or `2015-03-14`. NULL: the date isn't known.
    date            text,
    rating_quarters integer CHECK (rating_quarters BETWEEN 4 AND 40),
    review          text,
    PRIMARY KEY (entry_id, is_new, position),
    FOREIGN KEY (entry_id, is_new) REFERENCES entry_facts ON DELETE CASCADE
);

CREATE TABLE entry_shelf (
    entry_id       uuid    NOT NULL,
    is_new         boolean NOT NULL,
    -- The order of the shelves at the source, from 0.
    position       integer NOT NULL CHECK (position >= 0),
    name           text    NOT NULL,
    -- The place of the book on the shelf of the source.
    place_on_shelf integer,
    PRIMARY KEY (entry_id, is_new, position),
    FOREIGN KEY (entry_id, is_new) REFERENCES entry_facts ON DELETE CASCADE
);
