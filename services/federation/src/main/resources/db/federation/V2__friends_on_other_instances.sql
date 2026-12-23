-- The keys of this instance. The private keys are only in files.
CREATE TABLE instance_key (
    -- The order in the document. The last key is the newest one.
    position   bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    public_key bytea   NOT NULL UNIQUE CHECK (octet_length(public_key) = 32),
    -- By the key before it. NULL: the first key of the instance.
    signature  bytea CHECK (octet_length(signature) = 64),
    -- CURRENT signs the calls. NEXT waits until the published document has it.
    state      text    NOT NULL CHECK (state IN ('OLD', 'CURRENT', 'NEXT')),
    -- The administrator confirmed the backup.
    is_saved   boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX instance_key_one ON instance_key (state) WHERE state <> 'OLD';

-- The other instances that a live friendship or a message needs.
CREATE TABLE peer (
    domain            text PRIMARY KEY,
    -- The trusted key. NULL: no document arrived yet.
    pinned_key        bytea CHECK (octet_length(pinned_key) = 32),
    -- The keys with a proof that the pinned key replaced them, 32 bytes for each.
    older_keys        bytea       NOT NULL DEFAULT '' CHECK (octet_length(older_keys) % 32 = 0),
    -- A new key without a proof, after the recheck. Only a user can accept it.
    offered_key       bytea CHECK (octet_length(offered_key) = 32),
    offered_older_keys bytea CHECK (octet_length(offered_older_keys) % 32 = 0),
    -- A new key without a proof, during the recheck. It has no effect.
    candidate_key     bytea CHECK (octet_length(candidate_key) = 32),
    -- The number of later documents with the candidate.
    candidate_checks  integer     NOT NULL DEFAULT 0 CHECK (candidate_checks BETWEEN 0 AND 2),
    candidate_check_at timestamptz,
    -- `host:port`, with a space between two endpoints.
    endpoints         text        NOT NULL DEFAULT '',
    -- The document has other endpoints without a valid signature: the number of later loads with them. No call goes out.
    endpoint_checks   integer,
    -- With a space between two names. NULL: not known.
    features          text,
    -- The last answer to GetCapabilities. NULL: the next one is due.
    features_at       timestamptz,
    -- The last try to load the document, the next one, and the failures in a row.
    loaded_at         timestamptz,
    load_at           timestamptz NOT NULL,
    load_failures     integer     NOT NULL DEFAULT 0,
    -- The failed calls in a row. With 5 of them, only one call is sent at `call_at`.
    call_failures     integer     NOT NULL DEFAULT 0,
    call_at           timestamptz,
    -- For the administrator. No call because of a visit changes these values (P-049).
    is_reachable      boolean,
    last_error        text,
    last_error_day    date,
    -- The last message of the instance. The row stays for a fixed time after it, whoever the recipient is (P-046).
    received_at       timestamptz,
    CONSTRAINT peer_offer_is_complete CHECK ((offered_key IS NULL) = (offered_older_keys IS NULL)),
    CONSTRAINT peer_candidate_is_complete CHECK ((candidate_key IS NULL) = (candidate_check_at IS NULL)),
    CONSTRAINT peer_new_key_needs_pin CHECK (pinned_key IS NOT NULL OR (offered_key IS NULL AND candidate_key IS NULL))
);

ALTER TABLE friendship
    -- The own request that a crossing one replaced, or the other way round.
    ADD COLUMN superseded_id uuid,
    -- The key of the other instance for this friendship. NULL: this instance has no document of the domain yet.
    ADD COLUMN friend_key    bytea CHECK (octet_length(friend_key) = 32),
    -- A request next to a live record: the friend asks again, or the request has another key than the record.
    ADD COLUMN is_waiting    boolean NOT NULL DEFAULT false,
    -- The answer to the last visit.
    ADD COLUMN mark          text CHECK (mark IN ('NOT_AVAILABLE', 'PAUSED')),
    DROP CONSTRAINT friendship_state_check,
    ADD CONSTRAINT friendship_state_check
        CHECK (state IN ('SENT', 'RECEIVED', 'DECLINED', 'CONFIRMING', 'ACTIVE', 'ENDED')),
    DROP CONSTRAINT friendship_request_expires,
    ADD CONSTRAINT friendship_request_expires
        CHECK ((state IN ('SENT', 'RECEIVED', 'DECLINED', 'CONFIRMING')) = (expires_at IS NOT NULL)),
    DROP CONSTRAINT friendship_name_of_known_friend,
    ADD CONSTRAINT friendship_name_of_known_friend
        CHECK ((state IN ('RECEIVED', 'DECLINED', 'CONFIRMING', 'ACTIVE')) = (display_name IS NOT NULL)),
    ADD CONSTRAINT friendship_waiting_is_request CHECK (NOT is_waiting OR state IN ('RECEIVED', 'DECLINED')),
    ADD CONSTRAINT friendship_only_active_has_mark CHECK (mark IS NULL OR state = 'ACTIVE'),
    ADD CONSTRAINT friendship_remote_values CHECK (friend_domain IS NOT NULL
        OR (superseded_id IS NULL AND friend_key IS NULL AND NOT is_waiting AND mark IS NULL AND state <> 'CONFIRMING')),
    -- Two instances can select the same ID, so an ID belongs to an address.
    DROP CONSTRAINT friendship_account_id_friendship_id_key,
    ADD CONSTRAINT friendship_id_of_address
        UNIQUE NULLS NOT DISTINCT (account_id, friend_user_name, friend_domain, friendship_id);
DROP INDEX friendship_live;
-- One live record for an account and an address, and one request that waits next to it.
CREATE UNIQUE INDEX friendship_live ON friendship (account_id, friend_user_name, friend_domain, is_waiting)
    NULLS NOT DISTINCT WHERE state <> 'ENDED';
CREATE INDEX friendship_superseded ON friendship (account_id, superseded_id) WHERE superseded_id IS NOT NULL;
CREATE INDEX friendship_domain ON friendship (friend_domain) WHERE friend_domain IS NOT NULL;

-- The IDs of the received requests, and of the ends of unknown requests. A request with such an ID has no effect.
CREATE TABLE seen_request (
    account_id       uuid        NOT NULL,
    friend_domain    text        NOT NULL,
    friend_user_name text        NOT NULL,
    friendship_id    uuid        NOT NULL,
    seen_at          timestamptz NOT NULL,
    PRIMARY KEY (account_id, friend_domain, friend_user_name, friendship_id)
);
CREATE INDEX seen_request_time ON seen_request (seen_at);

-- RequestFriendship and EndFriendship of other instances. The service answered them and didn't handle them yet.
CREATE TABLE inbox (
    -- The order of the messages.
    id                  bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    domain              text        NOT NULL,
    sender_user_name    text        NOT NULL,
    recipient_user_name text        NOT NULL,
    kind                text        NOT NULL CHECK (kind IN ('REQUEST', 'END')),
    friendship_id       uuid        NOT NULL,
    display_name        text,
    invite_proof        bytea,
    -- The key of the signature.
    key                 bytea       NOT NULL CHECK (octet_length(key) = 32),
    received_at         timestamptz NOT NULL,
    -- The number of times that the service failed to handle it.
    failures            integer     NOT NULL DEFAULT 0,
    CONSTRAINT inbox_request_has_name CHECK ((kind = 'REQUEST') = (display_name IS NOT NULL))
);
CREATE INDEX inbox_pair ON inbox (domain, sender_user_name, recipient_user_name, id);

-- The requests and the ends from domains without a friendship, for one registrable domain and one day.
CREATE TABLE stranger_message (
    owner    text    NOT NULL,
    day      date    NOT NULL,
    messages integer NOT NULL,
    PRIMARY KEY (owner, day)
);
CREATE INDEX stranger_message_day ON stranger_message (day);

-- The messages to other instances. The ID gives the order for one account and one address.
CREATE TABLE outbox (
    id               bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    -- Its key is the expected key of the answer.
    record_id        uuid        NOT NULL REFERENCES friendship (id) ON DELETE CASCADE,
    account_id       uuid        NOT NULL,
    friend_user_name text        NOT NULL,
    friend_domain    text        NOT NULL,
    kind             text        NOT NULL CHECK (kind IN ('REQUEST', 'CONFIRM', 'END')),
    friendship_id    uuid        NOT NULL,
    superseded_id    uuid,
    -- The proof of the invite code, and the key ID in the link.
    invite_proof     bytea,
    invite_key_id    text,
    next_try_at      timestamptz NOT NULL,
    failures         integer     NOT NULL DEFAULT 0,
    expires_at       timestamptz NOT NULL
);
CREATE INDEX outbox_domain ON outbox (friend_domain, id);
CREATE INDEX outbox_record ON outbox (record_id);

-- The requests from the time before this service sent messages.
INSERT INTO peer (domain, load_at)
SELECT DISTINCT friend_domain, now() FROM friendship WHERE friend_domain IS NOT NULL AND state = 'SENT';
INSERT INTO outbox (record_id, account_id, friend_user_name, friend_domain, kind, friendship_id, next_try_at, expires_at)
SELECT id, account_id, friend_user_name, friend_domain, 'REQUEST', friendship_id, now(), expires_at
FROM friendship WHERE friend_domain IS NOT NULL AND state = 'SENT' ORDER BY sequence;
