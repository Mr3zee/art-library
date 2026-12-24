-- The registrable domain of the sender: each one can use only a part of the inbox. A message of an older version counts for its own domain,
-- until the service handles it after the start.
ALTER TABLE inbox ADD COLUMN owner text;
UPDATE inbox SET owner = domain;
ALTER TABLE inbox ALTER COLUMN owner SET NOT NULL;
CREATE INDEX inbox_owner ON inbox (owner, id);
