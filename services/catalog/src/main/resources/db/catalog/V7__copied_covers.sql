-- The image came from a friend, so it isn't in the export of the account.
ALTER TABLE cover_upload ADD COLUMN copied_from_friend boolean NOT NULL DEFAULT false;
