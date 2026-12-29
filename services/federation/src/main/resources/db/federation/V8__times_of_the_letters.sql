-- The times of the letters about keys. Without them, such a letter has another place in the rack after a reload.
-- For the old rows, the best known time is the last load, or the time of this update.
ALTER TABLE peer
    -- The time when this instance got the key that the other instance has now. NULL: no document arrived yet.
    ADD COLUMN current_key_at   timestamptz,
    -- The first day of `last_error` in a row. No time, as in `last_error_day` (P-049).
    ADD COLUMN last_error_since date;
UPDATE peer SET current_key_at = coalesce(loaded_at, now()) WHERE pinned_key IS NOT NULL;
UPDATE peer SET last_error_since = last_error_day;
ALTER TABLE peer
    ADD CONSTRAINT peer_key_has_time CHECK ((pinned_key IS NULL) = (current_key_at IS NULL)),
    ADD CONSTRAINT peer_error_has_first_day CHECK ((last_error IS NULL) = (last_error_since IS NULL));

-- The time when the key became the current one. For the state NEXT, it is the time when the key was made.
ALTER TABLE instance_key ADD COLUMN current_at timestamptz NOT NULL DEFAULT now();
