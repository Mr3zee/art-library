-- The front of a standing case has another shape for each number of seasons. So its part of the picture has a middle and a size, and no edges.
ALTER TABLE item
    -- The middle from the left and from the top, each from 0 to 10,000, and the size, from a third to 10,000.
    ADD COLUMN front_crop smallint[],
    ADD CONSTRAINT item_front_crop CHECK (
        front_crop IS NULL OR (kind = 'SERIES' AND array_length(front_crop, 1) = 3 AND array_position(front_crop, NULL) IS NULL
            AND front_crop[1] BETWEEN 0 AND 10000 AND front_crop[2] BETWEEN 0 AND 10000 AND front_crop[3] BETWEEN 3333 AND 10000)
    ),
    -- The part on a lid is at least a third of the picture. `item_poster_crop` has its other rules.
    ADD CONSTRAINT item_poster_crop_size CHECK (poster_crop IS NULL OR poster_crop[3] >= 3333),
    DROP CONSTRAINT item_crops_have_their_picture,
    ADD CONSTRAINT item_crops_have_their_picture CHECK (
        (crops_cover_key IS NULL) = (standing_crop IS NULL AND lying_crop IS NULL AND poster_crop IS NULL AND front_crop IS NULL)
    );
