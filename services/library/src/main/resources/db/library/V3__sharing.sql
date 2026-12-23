-- What the friends of the account see. They are the same for all friends.
ALTER TABLE account
    ADD COLUMN show_ratings     boolean NOT NULL DEFAULT true,
    ADD COLUMN show_dates       boolean NOT NULL DEFAULT true,
    ADD COLUMN show_reviews     boolean NOT NULL DEFAULT true,
    ADD COLUMN show_wishlist    boolean NOT NULL DEFAULT true,
    -- The owner saved the switches at least one time.
    ADD COLUMN sharing_reviewed boolean NOT NULL DEFAULT false,
    -- It increases with each change of the library, of the switches, and of the display name.
    ADD COLUMN sharing_counter  bigint  NOT NULL DEFAULT 0 CHECK (sharing_counter >= 0),
    ADD CONSTRAINT account_switches_are_on_until_reviewed
        CHECK (sharing_reviewed OR (show_ratings AND show_dates AND show_reviews AND show_wishlist));

-- True: no friend sees the item. An item on the cart can be hidden too.
ALTER TABLE item ADD COLUMN hidden boolean NOT NULL DEFAULT false;
