-- A user sees and revokes the own invite links (P-057). A revoked link has no row, as an unknown one.
ALTER TABLE friend_invite DROP CONSTRAINT friend_invite_pkey;
ALTER TABLE friend_invite
    -- The ID that the account sees.
    ADD COLUMN id         uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    ADD COLUMN created_at timestamptz,
    -- The last characters of the code. NULL: the link is older than this column.
    ADD COLUMN hint       text,
    ADD COLUMN used_at    timestamptz,
    ADD COLUMN sequence   bigint      NOT NULL GENERATED ALWAYS AS IDENTITY;
UPDATE friend_invite SET created_at = expires_at - interval '7 days';
ALTER TABLE friend_invite
    ALTER COLUMN id DROP DEFAULT,
    ALTER COLUMN created_at SET NOT NULL,
    ALTER COLUMN key DROP NOT NULL,
    ADD CONSTRAINT friend_invite_key UNIQUE (key),
    -- A used link stays in the list until its expiry. Its key has no use any more.
    ADD CONSTRAINT friend_invite_used_has_no_key CHECK ((key IS NULL) = (used_at IS NOT NULL));

ALTER TABLE friendship
    -- The key in the invite link isn't in the document of the instance, so the request never left (P-058). The sender sees that.
    ADD COLUMN has_invalid_invite boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT friendship_only_ended_has_invalid_invite CHECK (state = 'ENDED' OR NOT has_invalid_invite);
CREATE INDEX friendship_invalid_invite ON friendship (account_id) WHERE has_invalid_invite;

ALTER TABLE outbox
    -- The first valid document without the key of the invite link. A document with the key removes the time.
    ADD COLUMN link_missed_at timestamptz,
    -- A request with an invite link went out, so it can be at the other instance.
    ADD COLUMN is_tried       boolean NOT NULL DEFAULT false;
-- A failure is always after the check of the link.
UPDATE outbox SET is_tried = true WHERE invite_key_id IS NOT NULL AND failures > 0;
