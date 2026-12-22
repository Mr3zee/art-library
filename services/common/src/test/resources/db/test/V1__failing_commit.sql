CREATE TABLE entry (id integer NOT NULL);

-- A rollback doesn't reset a sequence, so it counts the attempts.
CREATE SEQUENCE attempts;

CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS
    'BEGIN PERFORM nextval(''attempts''); RAISE EXCEPTION ''No commit''; END';

-- The trigger runs at the commit.
CREATE CONSTRAINT TRIGGER fail_commit AFTER INSERT ON entry
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit();
