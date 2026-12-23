-- Each own key that another one replaced. No command clears this table, because other instances never accept such a key again.
-- `instance_key` has only the keys of the current document.
CREATE TABLE replaced_key (
    public_key bytea PRIMARY KEY
);

INSERT INTO replaced_key (public_key) SELECT public_key FROM instance_key WHERE state = 'OLD' ON CONFLICT DO NOTHING;
