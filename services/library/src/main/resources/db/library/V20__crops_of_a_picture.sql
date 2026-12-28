-- The parts of a cover belong to one picture. The catalog has the picture of an item, so this service can't know when it changes: it stores the key of the
-- picture with the parts, and a client shows them only for the picture with this key.

-- A part without a key belongs to no picture. No client wrote one before this version.
UPDATE item SET standing_crop = NULL, lying_crop = NULL WHERE standing_crop IS NOT NULL OR lying_crop IS NOT NULL;

ALTER TABLE item
    ADD COLUMN crops_cover_key text CHECK (crops_cover_key ~ '^[0-9A-Za-z-]{1,100}$'),
    -- The part on the lid of a can: left edge, upper edge, and height, each from 0 to 10,000.
    ADD COLUMN poster_crop     smallint[],
    ADD CONSTRAINT item_poster_crop CHECK (
        poster_crop IS NULL OR (kind IN ('FILM', 'SERIES') AND array_length(poster_crop, 1) = 3 AND array_position(poster_crop, NULL) IS NULL
            AND poster_crop[1] BETWEEN 0 AND 10000 AND poster_crop[2] >= 0 AND poster_crop[3] > 0
            AND poster_crop[2] + poster_crop[3] <= 10000)
    ),
    ADD CONSTRAINT item_crops_have_their_picture CHECK (
        (crops_cover_key IS NULL) = (standing_crop IS NULL AND lying_crop IS NULL AND poster_crop IS NULL)
    );
