-- The films, the series, and the games. The books stay in `edition`: their ISBNs, sizes, and works have no use for the other kinds.
CREATE TABLE record (
    id uuid PRIMARY KEY,
    -- Two records of one transaction have the same time, so the order needs its own column.
    created_order bigint GENERATED ALWAYS AS IDENTITY,
    created_at timestamptz NOT NULL,
    -- The time of the last values. Some sources allow a copy only for some months.
    updated_at timestamptz NOT NULL,
    kind text NOT NULL CHECK (kind IN ('FILM', 'SERIES', 'GAME')),
    -- Who the values come from: MANUAL, or the name of a source. For MANUAL, the key is the ID.
    source text NOT NULL,
    source_key text NOT NULL,
    created_by_account_id text,
    original_title text,
    original_language text,
    year integer,
    runtime_minutes integer CHECK (runtime_minutes IS NULL OR kind = 'FILM'),
    cover_key text REFERENCES cover (key),
    -- The address of the cover at the source, to try a failed download again.
    source_cover_url text,
    -- All titles in the form of `searchText`, the shown title first.
    search_text text NOT NULL,
    -- A source can use one key for a film and for a series.
    UNIQUE (source, kind, source_key),
    -- For the foreign keys of the tables that only one kind has.
    UNIQUE (id, kind),
    CHECK ((source = 'MANUAL') = (created_by_account_id IS NOT NULL)),
    -- No server reads an address that a user typed.
    CHECK (source <> 'MANUAL' OR source_cover_url IS NULL)
);

CREATE INDEX record_created_by_account_id ON record (created_by_account_id, created_at) WHERE created_by_account_id IS NOT NULL;
CREATE INDEX record_cover_key ON record (cover_key);

CREATE TABLE record_title (
    record_id uuid NOT NULL REFERENCES record (id) ON DELETE CASCADE,
    -- A language tag, for example en-US.
    language text NOT NULL,
    title text NOT NULL,
    -- In the form of `sortTitle`. The order is the same on each server.
    sort_title text COLLATE "C" NOT NULL,
    PRIMARY KEY (record_id, language)
);

CREATE TABLE record_credit (
    record_id uuid NOT NULL,
    kind text NOT NULL,
    role text NOT NULL,
    position integer NOT NULL,
    name text NOT NULL,
    PRIMARY KEY (record_id, role, position),
    FOREIGN KEY (record_id, kind) REFERENCES record (id, kind) ON DELETE CASCADE,
    CHECK (kind = CASE role WHEN 'DIRECTOR' THEN 'FILM' WHEN 'CREATOR' THEN 'SERIES' WHEN 'DEVELOPER' THEN 'GAME' WHEN 'PUBLISHER' THEN 'GAME' END)
);

-- The keys of a record in outside databases. A source that joins two records gives the record two keys of this source, so an old key
-- needs no table of its own. A manual record has none: a second user with the same key would learn that somebody else has it.
CREATE TABLE record_identifier (
    kind text NOT NULL,
    source text NOT NULL CHECK (source ~ '^[a-z0-9_]{1,30}$'),
    key text NOT NULL,
    record_id uuid NOT NULL,
    PRIMARY KEY (kind, source, key),
    FOREIGN KEY (record_id, kind) REFERENCES record (id, kind) ON DELETE CASCADE
);

CREATE INDEX record_identifier_record_id ON record_identifier (record_id);

CREATE TABLE season (
    record_id uuid NOT NULL,
    kind text NOT NULL DEFAULT 'SERIES' CHECK (kind = 'SERIES'),
    -- 0 is the specials.
    number integer NOT NULL CHECK (number >= 0),
    name text,
    -- NULL: nobody knows it.
    episodes integer CHECK (episodes >= 0),
    year integer,
    PRIMARY KEY (record_id, number),
    FOREIGN KEY (record_id, kind) REFERENCES record (id, kind) ON DELETE CASCADE
);

CREATE TABLE game_edition (
    record_id uuid NOT NULL,
    kind text NOT NULL DEFAULT 'GAME' CHECK (kind = 'GAME'),
    position integer NOT NULL,
    platform text NOT NULL,
    case_family text NOT NULL,
    -- The name and the code that a user wrote for a platform that the library doesn't know.
    own_name text,
    own_code text CHECK (char_length(own_code) IN (2, 3)),
    PRIMARY KEY (record_id, position),
    UNIQUE NULLS NOT DISTINCT (record_id, platform, case_family, own_code),
    FOREIGN KEY (record_id, kind) REFERENCES record (id, kind) ON DELETE CASCADE,
    CHECK (platform = 'OTHER' OR own_code IS NULL),
    CHECK ((own_name IS NULL) = (own_code IS NULL))
);

-- The additions to a game: they aren't records.
CREATE TABLE game_part (
    record_id uuid NOT NULL,
    kind text NOT NULL DEFAULT 'GAME' CHECK (kind = 'GAME'),
    position integer NOT NULL,
    part_kind text NOT NULL CHECK (part_kind IN ('DLC', 'EXPANSION')),
    name text NOT NULL,
    PRIMARY KEY (record_id, position),
    FOREIGN KEY (record_id, kind) REFERENCES record (id, kind) ON DELETE CASCADE
);
