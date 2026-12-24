-- One complete time through a work: a read, a watch, or a play. It has the day on which it ended, and never a day on which it started.
ALTER TABLE read RENAME TO experience;
ALTER INDEX read_order RENAME TO experience_order;
ALTER TABLE experience RENAME CONSTRAINT read_pkey TO experience_pkey;
ALTER TABLE experience RENAME CONSTRAINT read_date_check TO experience_date_check;
ALTER TABLE experience RENAME CONSTRAINT read_rating_quarters_check TO experience_rating_quarters_check;
ALTER TABLE experience RENAME CONSTRAINT read_review_check TO experience_review_check;
ALTER TABLE experience
    ADD COLUMN kind    text,
    -- NULL: the complete work. 0 is the specials.
    ADD COLUMN season  integer CHECK (season >= 0),
    ADD COLUMN venue   text CHECK (venue IN ('CINEMA', 'HOME', 'ELSEWHERE')),
    ADD COLUMN extent  text CHECK (extent IN ('STORY', 'EVERYTHING')),
    ADD COLUMN minutes integer CHECK (minutes >= 0);
UPDATE experience SET kind = item.kind FROM item WHERE item.id = experience.item_id;
ALTER TABLE experience
    ALTER COLUMN kind SET NOT NULL,
    DROP CONSTRAINT read_item_id_fkey,
    ADD FOREIGN KEY (item_id, kind) REFERENCES item (id, kind) ON DELETE CASCADE,
    ADD CONSTRAINT experience_facts_of_kind CHECK (
        (season IS NULL OR kind = 'SERIES')
        AND (venue IS NULL OR kind IN ('FILM', 'SERIES'))
        AND (num_nonnulls(extent, minutes) = 0 OR kind = 'GAME')
    );

-- What the user saw of a season, and the rating and the review of a season that isn't finished. Without a value, a season has no row.
CREATE TABLE season_progress (
    item_id                 uuid    NOT NULL,
    kind                    text    NOT NULL DEFAULT 'SERIES' CHECK (kind = 'SERIES'),
    season                  integer NOT NULL CHECK (season >= 0),
    episodes                integer NOT NULL DEFAULT 0 CHECK (episodes >= 0),
    opinion_rating_quarters smallint CHECK (opinion_rating_quarters BETWEEN 4 AND 40),
    opinion_review          text CHECK (opinion_review <> ''),
    PRIMARY KEY (item_id, season),
    FOREIGN KEY (item_id, kind) REFERENCES item (id, kind) ON DELETE CASCADE,
    CONSTRAINT season_progress_content CHECK (episodes > 0 OR num_nonnulls(opinion_rating_quarters, opinion_review) > 0)
);

-- A season has its own notes. They stay in this table, because the filter for friends must not use it.
ALTER TABLE private_notes
    ADD COLUMN kind   text,
    -- NULL: the notes of the item.
    ADD COLUMN season integer CHECK (season >= 0);
UPDATE private_notes SET kind = item.kind FROM item WHERE item.id = private_notes.item_id;
ALTER TABLE private_notes
    ALTER COLUMN kind SET NOT NULL,
    DROP CONSTRAINT private_notes_pkey,
    DROP CONSTRAINT private_notes_item_id_fkey,
    ADD CONSTRAINT private_notes_key UNIQUE NULLS NOT DISTINCT (item_id, season),
    ADD FOREIGN KEY (item_id, kind) REFERENCES item (id, kind) ON DELETE CASCADE,
    ADD CONSTRAINT private_notes_season_of_series CHECK (season IS NULL OR kind = 'SERIES');

ALTER TABLE item
    -- The third position beside standing and lying: the front cover is to the reader.
    ADD COLUMN face_out         boolean NOT NULL DEFAULT false,
    -- The edition of a game whose case is on the shelf. The size, the color, and the code of the spine depend on it.
    ADD COLUMN edition_platform text,
    ADD COLUMN edition_case     text,
    ADD COLUMN edition_store    text,
    ADD COLUMN edition_own_name text,
    ADD COLUMN edition_own_code text CHECK (char_length(edition_own_code) IN (2, 3)),
    -- The total that the user wrote. NULL: the total is the sum of the plays.
    ADD COLUMN total_minutes    integer CHECK (total_minutes >= 0),
    -- The part of the cover on a standing and on a lying item: left edge, upper edge, and height, each from 0 to 10,000.
    ADD COLUMN standing_crop    smallint[],
    ADD COLUMN lying_crop       smallint[],
    ADD CONSTRAINT item_face_out_in_no_stack CHECK (NOT face_out OR stack_id IS NULL),
    ADD CONSTRAINT item_edition CHECK (
        (edition_platform IS NULL OR kind = 'GAME')
        AND (edition_platform IS NULL) = (edition_case IS NULL)
        AND (edition_store IS NULL OR edition_platform IS NOT DISTINCT FROM 'PC')
        AND (edition_own_code IS NULL OR edition_platform IS NOT DISTINCT FROM 'OTHER')
        AND (edition_own_name IS NULL) = (edition_own_code IS NULL)
    ),
    ADD CONSTRAINT item_total_minutes CHECK (total_minutes IS NULL OR (kind = 'GAME' AND (shelf_id IS NOT NULL OR crated))),
    ADD CONSTRAINT item_crop CHECK (
        (standing_crop IS NULL OR (array_length(standing_crop, 1) = 3 AND array_position(standing_crop, NULL) IS NULL
            AND standing_crop[1] BETWEEN 0 AND 10000 AND standing_crop[2] >= 0 AND standing_crop[3] > 0
            AND standing_crop[2] + standing_crop[3] <= 10000))
        AND (lying_crop IS NULL OR (array_length(lying_crop, 1) = 3 AND array_position(lying_crop, NULL) IS NULL
            AND lying_crop[1] BETWEEN 0 AND 10000 AND lying_crop[2] >= 0 AND lying_crop[3] > 0
            AND lying_crop[2] + lying_crop[3] <= 10000))
    ),
    -- One set of names for all kinds, and two names that only one kind has.
    DROP CONSTRAINT item_built_in_status,
    ADD CONSTRAINT item_built_in_status CHECK (
        built_in_status IN ('NOT_STARTED', 'IN_PROGRESS', 'FINISHED', 'POSTPONED', 'DROPPED')
        OR (built_in_status = 'WAITING' AND kind = 'SERIES')
        OR (built_in_status = 'ENDLESS' AND kind = 'GAME')
    );

-- The copies that the user owns. For a game, these are the ones beside the edition on the shelf. A table of its own, because the filter for friends
-- must not use it.
CREATE TABLE holding (
    item_id     uuid    NOT NULL,
    kind        text    NOT NULL CHECK (kind IN ('FILM', 'SERIES', 'GAME')),
    -- The order of the stamps on the card: 0, 1, 2.
    position    integer NOT NULL CHECK (position >= 0),
    -- Films and series.
    medium      text CHECK (medium IN ('VHS', 'DVD', 'BLU_RAY', 'UHD_BLU_RAY', 'DIGITAL')),
    -- Games.
    platform    text,
    case_family text,
    store       text,
    own_name    text,
    own_code    text CHECK (char_length(own_code) IN (2, 3)),
    PRIMARY KEY (item_id, position),
    CONSTRAINT holding_key UNIQUE NULLS NOT DISTINCT (item_id, medium, platform, case_family, store, own_code),
    FOREIGN KEY (item_id, kind) REFERENCES item (id, kind) ON DELETE CASCADE,
    CONSTRAINT holding_facts_of_kind CHECK (
        CASE kind
            WHEN 'GAME' THEN medium IS NULL AND num_nonnulls(platform, case_family) = 2
            ELSE medium IS NOT NULL AND num_nonnulls(platform, case_family, store, own_name, own_code) = 0
        END
        AND (store IS NULL OR platform = 'PC')
        AND (own_code IS NULL OR platform = 'OTHER')
        AND (own_name IS NULL) = (own_code IS NULL)
    )
);

-- A crossed-out line keeps the new facts too, so RestoreLine writes them again.
ALTER TABLE crossed_out_line RENAME COLUMN read_sequence TO experience_sequence;
ALTER TABLE crossed_out_line
    DROP CONSTRAINT crossed_out_line_kind_check,
    DROP CONSTRAINT crossed_out_line_content,
    ADD COLUMN item_kind text,
    -- NULL: a line about the complete work.
    ADD COLUMN season    integer CHECK (season >= 0),
    ADD COLUMN venue     text CHECK (venue IN ('CINEMA', 'HOME', 'ELSEWHERE')),
    ADD COLUMN extent    text CHECK (extent IN ('STORY', 'EVERYTHING')),
    ADD COLUMN minutes   integer CHECK (minutes >= 0);
UPDATE crossed_out_line SET item_kind = item.kind, kind = CASE crossed_out_line.kind WHEN 'READ' THEN 'EXPERIENCE' ELSE crossed_out_line.kind END
    FROM item WHERE item.id = crossed_out_line.item_id;
ALTER TABLE crossed_out_line
    ALTER COLUMN item_kind SET NOT NULL,
    DROP CONSTRAINT crossed_out_line_item_id_fkey,
    ADD FOREIGN KEY (item_id, item_kind) REFERENCES item (id, kind) ON DELETE CASCADE,
    ADD CONSTRAINT crossed_out_line_kind CHECK (kind IN ('EXPERIENCE', 'OPINION', 'NOTES')),
    ADD CONSTRAINT crossed_out_line_content CHECK (
        CASE kind
            WHEN 'EXPERIENCE' THEN experience_sequence IS NOT NULL
            WHEN 'OPINION' THEN num_nonnulls(experience_sequence, date, venue, extent, minutes) = 0 AND num_nonnulls(rating_quarters, text) > 0
            ELSE num_nonnulls(experience_sequence, date, rating_quarters, venue, extent, minutes) = 0 AND text IS NOT NULL
        END
    ),
    ADD CONSTRAINT crossed_out_line_facts_of_kind CHECK (
        (season IS NULL OR item_kind = 'SERIES')
        AND (venue IS NULL OR item_kind IN ('FILM', 'SERIES'))
        AND (num_nonnulls(extent, minutes) = 0 OR item_kind = 'GAME')
    );
