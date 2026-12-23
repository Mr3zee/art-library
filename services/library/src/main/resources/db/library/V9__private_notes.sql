-- Only the owner reads them. The filter for friends must not use this table.
CREATE TABLE private_notes (
    item_id uuid PRIMARY KEY REFERENCES item ON DELETE CASCADE,
    text    text NOT NULL CHECK (text <> '')
);
