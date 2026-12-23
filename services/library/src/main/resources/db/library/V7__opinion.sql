-- The rating and the review of a book that the user didn't finish. A read is always a finished book.
ALTER TABLE item
    ADD COLUMN opinion_rating_quarters smallint CHECK (opinion_rating_quarters BETWEEN 4 AND 40),
    ADD COLUMN opinion_review          text CHECK (opinion_review <> ''),
    ADD CONSTRAINT item_opinion_on_shelf_only
        CHECK (shelf_id IS NOT NULL OR num_nonnulls(opinion_rating_quarters, opinion_review) = 0);
