-- Since when no record of the account has this cover. NULL: a record has it, or the service didn't look yet.
-- The service deletes the upload one day after this time, and the cover when nobody else has it.
ALTER TABLE cover_upload ADD COLUMN unused_since timestamptz;
