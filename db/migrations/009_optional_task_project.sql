-- Standalone tasks do not need a placeholder project. Keep existing links intact.
ALTER TABLE tm_task ALTER COLUMN project_id DROP NOT NULL;
