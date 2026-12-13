ALTER TABLE tm_task DROP CONSTRAINT tm_task_color_check;
ALTER TABLE tm_task ADD CONSTRAINT tm_task_color_check CHECK (
  color IN ('blue','green','orange','red','purple','teal','gray')
  OR color ~ '^#[0-9a-fA-F]{6}$'
);
