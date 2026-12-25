-- One set of names for all kinds: "read" fits no film. The names for the readers are texts of the client.
ALTER TABLE item DROP CONSTRAINT item_built_in_status_check;
UPDATE item SET built_in_status = CASE built_in_status
    WHEN 'UNREAD' THEN 'NOT_STARTED'
    WHEN 'READING' THEN 'IN_PROGRESS'
    WHEN 'READ' THEN 'FINISHED'
    ELSE built_in_status
END;
ALTER TABLE item ADD CONSTRAINT item_built_in_status CHECK (built_in_status IN ('NOT_STARTED', 'IN_PROGRESS', 'FINISHED', 'POSTPONED', 'DROPPED'));
