-- The table has at most one row.
CREATE TABLE instance (
    id     boolean PRIMARY KEY DEFAULT true CHECK (id),
    -- NULL: the instance has no domain.
    domain text,
    mode   text NOT NULL CHECK (mode IN ('OFF', 'OPEN', 'ALLOWLIST')),
    CONSTRAINT instance_contact_needs_domain CHECK (domain IS NOT NULL OR mode = 'OFF')
);

-- The block list and the allowlist of the administrator.
CREATE TABLE peer_rule (
    id       uuid PRIMARY KEY,
    list     text   NOT NULL CHECK (list IN ('BLOCK', 'ALLOW')),
    pattern  text   NOT NULL,
    -- The order of creation.
    sequence bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    UNIQUE (list, pattern)
);

-- The accounts with federation turned off.
CREATE TABLE account_rule (
    account_id uuid PRIMARY KEY
);

-- The order of the friendships and the letters of an account. A list of letters has rows of both tables.
CREATE SEQUENCE entry_sequence;

-- The record of one account for one address. Two friends on this instance have two rows with the same `friendship_id`.
CREATE TABLE friendship (
    -- The ID that the account sees.
    id                uuid PRIMARY KEY,
    friendship_id     uuid        NOT NULL,
    -- The ID without bits: no account has the name. Such a row is always ENDED.
    account_id        uuid        NOT NULL,
    friend_user_name  text        NOT NULL,
    -- NULL: the friend is on this instance.
    friend_domain     text,
    -- NULL: the friend is on another instance, or no account has the name.
    friend_account_id uuid,
    display_name      text,
    state             text        NOT NULL CHECK (state IN ('SENT', 'RECEIVED', 'DECLINED', 'ACTIVE', 'ENDED')),
    -- The account sent the request.
    is_own_request    boolean     NOT NULL,
    -- The sender canceled the declined request.
    is_canceled       boolean     NOT NULL,
    started_at        timestamptz NOT NULL,
    expires_at        timestamptz,
    ended_at          timestamptz,
    sequence          bigint      NOT NULL DEFAULT nextval('entry_sequence'),
    UNIQUE (account_id, friendship_id),
    CONSTRAINT friendship_request_expires CHECK ((state IN ('SENT', 'RECEIVED', 'DECLINED')) = (expires_at IS NOT NULL)),
    CONSTRAINT friendship_end_has_time CHECK ((state = 'ENDED') = (ended_at IS NOT NULL)),
    -- A sender knows no name (P-046), and the name is deleted at the end.
    CONSTRAINT friendship_name_of_known_friend
        CHECK ((state IN ('RECEIVED', 'DECLINED', 'ACTIVE')) = (display_name IS NOT NULL)),
    CONSTRAINT friendship_only_declined_is_canceled CHECK (state = 'DECLINED' OR NOT is_canceled),
    CONSTRAINT friendship_friend_is_local_or_remote CHECK (friend_domain IS NULL OR friend_account_id IS NULL),
    CONSTRAINT friendship_active_has_friend
        CHECK (state <> 'ACTIVE' OR friend_domain IS NOT NULL OR friend_account_id IS NOT NULL)
);
-- One live record for an account and an address.
CREATE UNIQUE INDEX friendship_live ON friendship (account_id, friend_user_name, friend_domain) NULLS NOT DISTINCT
    WHERE state <> 'ENDED';
CREATE INDEX friendship_requests ON friendship (account_id, started_at) WHERE is_own_request;
CREATE INDEX friendship_expiry ON friendship (expires_at);
CREATE INDEX friendship_end ON friendship (ended_at);

-- The letters that aren't a friendship in the state RECEIVED.
CREATE TABLE letter (
    id               uuid PRIMARY KEY,
    account_id       uuid        NOT NULL,
    kind             text        NOT NULL CHECK (kind IN ('INVITE_USED')),
    friend_user_name text        NOT NULL,
    friend_domain    text,
    display_name     text        NOT NULL,
    received_at      timestamptz NOT NULL,
    sequence         bigint      NOT NULL DEFAULT nextval('entry_sequence')
);
CREATE INDEX letter_account ON letter (account_id);

CREATE TABLE user_block (
    id         uuid PRIMARY KEY,
    account_id uuid   NOT NULL,
    -- NULL: the block is for the complete domain.
    user_name  text,
    -- NULL: the user is on this instance.
    domain     text,
    sequence   bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
    CONSTRAINT user_block_has_target CHECK (user_name IS NOT NULL OR domain IS NOT NULL),
    UNIQUE NULLS NOT DISTINCT (account_id, user_name, domain)
);

CREATE TABLE friend_invite (
    -- The SHA-256 hash of the code and the address of the maker. "Invite links" in docs/federation.md has the form.
    key        bytea PRIMARY KEY CHECK (octet_length(key) = 32),
    account_id uuid        NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX friend_invite_account ON friend_invite (account_id);
CREATE INDEX friend_invite_expiry ON friend_invite (expires_at);
