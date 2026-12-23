-- True: the account is older than the friends, and its owner didn't put the letter about them away. A new account never gets the letter.
-- V4 belongs to the ratings in quarters.
ALTER TABLE account ADD COLUMN friends_letter boolean NOT NULL DEFAULT false;
UPDATE account SET friends_letter = true;
