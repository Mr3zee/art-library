ALTER TABLE instance
    -- `host:port` in the own document, and its number. The number rises with each change of the endpoint and never falls.
    ADD COLUMN endpoint          text,
    ADD COLUMN endpoints_version bigint NOT NULL DEFAULT 0;

ALTER TABLE peer
    -- The highest number that the pinned key signed for `endpoints`. NULL: none yet.
    ADD COLUMN endpoints_version         bigint,
    -- The same for the offered key.
    ADD COLUMN offered_endpoints         text NOT NULL DEFAULT '',
    ADD COLUMN offered_endpoints_version bigint;
COMMENT ON COLUMN peer.endpoint_checks IS
    'The document has other endpoints without a proof: the number of later loads with them. The calls continue to the endpoints with a proof.';

-- With an offered key, `endpoints` had the ones of that key.
UPDATE peer SET offered_endpoints = endpoints, endpoints = '' WHERE offered_key IS NOT NULL;
