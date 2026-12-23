-- A rating is a number from 1 to 10 in steps of 0.25. The column has the number of quarters: 8.75 is 35.
ALTER TABLE read DROP CONSTRAINT read_rating_check;
ALTER TABLE read RENAME COLUMN rating TO rating_quarters;
UPDATE read SET rating_quarters = rating_quarters * 4;
ALTER TABLE read ADD CONSTRAINT read_rating_quarters_check CHECK (rating_quarters BETWEEN 4 AND 40);
