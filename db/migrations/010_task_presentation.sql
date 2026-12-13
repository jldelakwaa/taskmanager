ALTER TABLE tm_task ADD COLUMN color text NOT NULL DEFAULT 'blue'
  CHECK (color IN ('blue','green','orange','red','purple','teal','gray'));
ALTER TABLE tm_task ADD COLUMN description_doc jsonb;

