-- Optional dispatch data. Existing tasks keep their schedule and assignment.
ALTER TABLE tm_task ADD COLUMN dispatch jsonb;
CREATE TABLE tm_resource (
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('person','vehicle','client')),
  name text NOT NULL,
  details jsonb NOT NULL,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(workspace_id,id)
);
CREATE UNIQUE INDEX tm_resource_plate ON tm_resource(workspace_id,upper(details->>'plate')) WHERE kind='vehicle';
CREATE UNIQUE INDEX tm_resource_member ON tm_resource(workspace_id,(details->>'member')) WHERE kind='person' AND details->>'member'<>'';
CREATE TABLE tm_booking (
  workspace_id text NOT NULL,
  id uuid PRIMARY KEY,
  resource_id uuid NOT NULL,
  task_id uuid,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '',
  CHECK (starts_at < ends_at),
  FOREIGN KEY(workspace_id,resource_id) REFERENCES tm_resource(workspace_id,id),
  FOREIGN KEY(workspace_id,task_id) REFERENCES tm_task(workspace_id,id) ON DELETE CASCADE,
  UNIQUE(workspace_id,task_id,resource_id)
);
CREATE INDEX tm_booking_period ON tm_booking(workspace_id,resource_id,ends_at,starts_at);
CREATE INDEX tm_dispatch_schedule ON tm_task(workspace_id, scheduled_start) WHERE dispatch IS NOT NULL AND archived_at IS NULL;
ALTER TABLE tm_resource ENABLE ROW LEVEL SECURITY;
ALTER TABLE tm_booking ENABLE ROW LEVEL SECURITY;
