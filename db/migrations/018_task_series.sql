-- Existing repeated tasks have no reliable grouping information.
ALTER TABLE tm_task ADD COLUMN series_id uuid, ADD COLUMN series_position integer,
  ADD CONSTRAINT tm_series_pair CHECK ((series_id IS NULL AND series_position IS NULL) OR
    (series_id IS NOT NULL AND series_position IS NOT NULL AND series_position BETWEEN 1 AND 26));
CREATE UNIQUE INDEX tm_task_series_order ON tm_task(workspace_id,series_id,series_position) WHERE series_id IS NOT NULL;
