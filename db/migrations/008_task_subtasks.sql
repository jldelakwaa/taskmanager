-- A checklist belongs to its task and inherits its permissions and history.
ALTER TABLE tm_task ADD COLUMN subtasks jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(subtasks) = 'array' AND jsonb_array_length(subtasks) <= 50);
