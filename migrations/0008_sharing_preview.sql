ALTER TABLE content ADD COLUMN share_description TEXT;
ALTER TABLE content ADD COLUMN share_metadata_enabled INTEGER NOT NULL DEFAULT 0 CHECK (share_metadata_enabled IN (0, 1));
