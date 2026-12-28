-- The tray of the reading wheel that an item of the wishlist is on, from 0 (P-235). An item on a shelf or in the crate has none.
ALTER TABLE item
    ADD COLUMN tray integer CHECK (tray >= 0),
    ADD CONSTRAINT item_tray_on_wishlist_only CHECK ((tray IS NOT NULL) = (shelf_id IS NULL AND NOT crated));
