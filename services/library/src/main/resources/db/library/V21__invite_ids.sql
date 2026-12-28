-- An administrator cancels an invite by this ID. The code is a secret, and only its hash is here, so no answer has a part of it.
ALTER TABLE invite ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
