-- Each room is open to friends as soon as it exists, and its owner can close it. There is no "not asked" any more. The new counter tells `federation` that
-- the list of the shared rooms changed. 0 is the answer for a room that friends don't see, so a shared room never has it.
ALTER TABLE wing_state
    ALTER COLUMN is_shared TYPE boolean USING true,
    ALTER COLUMN is_shared SET DEFAULT true,
    ALTER COLUMN is_shared SET NOT NULL,
    ALTER COLUMN sharing_counter TYPE bigint USING sharing_counter + 1,
    ALTER COLUMN sharing_counter SET DEFAULT 1,
    ADD CONSTRAINT wing_state_shared_has_counter CHECK (NOT is_shared OR sharing_counter > 0);

-- The hours of a game, "story" or "everything" of a play, and the episodes, the rating, and the review of an unfinished season.
ALTER TABLE account
    ADD COLUMN show_progress boolean NOT NULL DEFAULT true,
    DROP CONSTRAINT account_switches_are_on_until_reviewed,
    ADD CONSTRAINT account_switches_are_on_until_reviewed
        CHECK (sharing_reviewed OR (show_ratings AND show_dates AND show_reviews AND show_wishlist AND show_progress));
