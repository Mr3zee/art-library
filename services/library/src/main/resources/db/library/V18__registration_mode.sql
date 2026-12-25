-- The settings of the instance: one row. The service inserts it at its first start, with REGISTRATION_MODE. After that, only an administrator changes it.
CREATE TABLE instance_settings (
    id                boolean PRIMARY KEY DEFAULT true CHECK (id),
    registration_mode text NOT NULL CHECK (registration_mode IN ('OPEN', 'INVITE', 'CLOSED'))
);
