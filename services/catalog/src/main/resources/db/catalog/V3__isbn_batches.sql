-- The jobs that find the editions of many ISBNs.
CREATE TABLE isbn_batch (
    id uuid PRIMARY KEY,
    created_order bigint GENERATED ALWAYS AS IDENTITY,
    account_id text NOT NULL,
    created_at timestamptz NOT NULL,
    canceled boolean NOT NULL DEFAULT false
);

CREATE INDEX isbn_batch_account_id ON isbn_batch (account_id);

CREATE TABLE isbn_batch_item (
    batch_id uuid NOT NULL REFERENCES isbn_batch (id) ON DELETE CASCADE,
    position integer NOT NULL,
    isbn13 text NOT NULL,
    state text NOT NULL,
    -- The source that a pending item waits for.
    source text NOT NULL,
    -- The failed attempts with this source.
    attempts integer NOT NULL DEFAULT 0,
    -- How often the group of this item failed, except for an outage of the source. More splits mean a smaller group.
    splits integer NOT NULL DEFAULT 0,
    -- An earlier source didn't answer, so the result can't be NOT_FOUND.
    unanswered boolean NOT NULL DEFAULT false,
    edition_id uuid REFERENCES edition (id),
    PRIMARY KEY (batch_id, position),
    CHECK ((state = 'FOUND') = (edition_id IS NOT NULL))
);

CREATE INDEX isbn_batch_item_pending ON isbn_batch_item (source, splits, attempts, position) WHERE state = 'PENDING';

-- The editions that wait for the download of their cover in the background.
CREATE TABLE cover_download (
    edition_id uuid PRIMARY KEY REFERENCES edition (id),
    created_order bigint GENERATED ALWAYS AS IDENTITY,
    attempts integer NOT NULL DEFAULT 0
);
