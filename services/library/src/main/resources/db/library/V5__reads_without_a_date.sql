-- Without a date, the user doesn't know when the read was. Such a read is older than all reads with a date.
ALTER TABLE read ALTER COLUMN date DROP NOT NULL;
DROP INDEX read_order;
CREATE INDEX read_order ON read (item_id, date DESC NULLS LAST, sequence DESC);
