-- The order that the user made by hand, from before a tidy-up. Either each item of a shelf has a value, or none.
ALTER TABLE item
    ADD COLUMN hand_position integer CHECK (hand_position >= 0),
    ADD CONSTRAINT item_hand_position_on_shelf_only CHECK (hand_position IS NULL OR shelf_id IS NOT NULL);
