-- An item is on a shelf, on the cart, or in the crate. An item in the crate is out of the library until the user takes it back or
-- empties the crate.
ALTER TABLE item
    -- True: the item is in the crate. Then shelf_id is NULL, and position is the place in the crate.
    ADD COLUMN crated boolean NOT NULL DEFAULT false,
    -- Where the item was. NULL with a status: its shelf is gone. NULL without a status: it was on the cart.
    ADD COLUMN crated_from_shelf_id uuid,
    -- The largest integer means the end of the list.
    ADD COLUMN crated_from_position integer CHECK (crated_from_position >= 0),
    ADD CONSTRAINT item_crated_has_no_shelf CHECK (NOT crated OR shelf_id IS NULL),
    ADD CONSTRAINT item_crated_from
        CHECK (crated = (crated_from_position IS NOT NULL) AND (crated OR crated_from_shelf_id IS NULL)),
    ADD FOREIGN KEY (account_id, crated_from_shelf_id)
        REFERENCES shelf (account_id, id) ON DELETE SET NULL (crated_from_shelf_id);

-- The crate and the cart have their own positions.
ALTER TABLE item
    DROP CONSTRAINT item_account_id_shelf_id_position_key,
    ADD CONSTRAINT item_place_key
        UNIQUE NULLS NOT DISTINCT (account_id, shelf_id, crated, position) DEFERRABLE INITIALLY DEFERRED;

-- An item in the crate keeps its status and its opinion. An item from the cart has none.
ALTER TABLE item
    DROP CONSTRAINT item_status_on_shelf_only,
    ADD CONSTRAINT item_status_on_shelf_only CHECK (
        CASE
            WHEN shelf_id IS NOT NULL OR crated_from_shelf_id IS NOT NULL THEN num_nonnulls(built_in_status, custom_status_id) = 1
            WHEN crated THEN num_nonnulls(built_in_status, custom_status_id) <= 1
            ELSE num_nonnulls(built_in_status, custom_status_id) = 0
        END
    ),
    DROP CONSTRAINT item_opinion_on_shelf_only,
    ADD CONSTRAINT item_opinion_on_shelf_only
        CHECK (shelf_id IS NOT NULL OR crated OR num_nonnulls(opinion_rating_quarters, opinion_review) = 0);
