CREATE TABLE work (
    id uuid PRIMARY KEY,
    source text NOT NULL,
    -- The key of the work at the source. A source without works uses the key of the edition.
    source_key text NOT NULL,
    title text NOT NULL,
    authors text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (source, source_key)
);

-- The index of the cover files. The key is also the name of the file.
CREATE TABLE cover (
    key text PRIMARY KEY,
    content_type text NOT NULL,
    width integer NOT NULL,
    height integer NOT NULL,
    dominant_colors text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE edition (
    id uuid PRIMARY KEY,
    -- Two editions of one transaction have the same time, so the order needs its own column.
    created_order bigint GENERATED ALWAYS AS IDENTITY,
    created_at timestamptz NOT NULL DEFAULT now(),
    work_id uuid NOT NULL REFERENCES work (id),
    source text NOT NULL,
    source_key text NOT NULL,
    created_by_account_id text,
    isbn13 text,
    title text NOT NULL,
    subtitle text,
    authors text[] NOT NULL,
    publisher text,
    publish_date text,
    page_count integer,
    height_mm integer,
    width_mm integer,
    thickness_mm integer,
    language text,
    cover_key text REFERENCES cover (key),
    -- The address of the cover at the source, to try a failed download again.
    source_cover_url text,
    UNIQUE (source, source_key),
    CHECK ((source = 'MANUAL') = (created_by_account_id IS NOT NULL))
);

CREATE INDEX edition_work_id ON edition (work_id);

-- All ISBNs of the editions from the sources: one edition can have several. Manual editions aren't here,
-- because a lookup never returns them.
CREATE TABLE edition_isbn (
    isbn13 text NOT NULL,
    edition_id uuid NOT NULL REFERENCES edition (id),
    PRIMARY KEY (isbn13, edition_id)
);

-- Old keys of editions that the source merged into another edition.
CREATE TABLE edition_alias (
    source text NOT NULL,
    source_key text NOT NULL,
    edition_id uuid NOT NULL REFERENCES edition (id),
    PRIMARY KEY (source, source_key)
);
