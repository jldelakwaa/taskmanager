CREATE TABLE tm_notification_preference (
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  due_reminders boolean NOT NULL DEFAULT false,
  PRIMARY KEY (workspace_id,user_id)
);

CREATE TABLE tm_notification (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  task_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('assigned','rescheduled','due')),
  event_key text NOT NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  FOREIGN KEY (workspace_id,task_id) REFERENCES tm_task(workspace_id,id) ON DELETE CASCADE,
  UNIQUE (workspace_id,user_id,task_id,kind,event_key)
);
CREATE INDEX tm_notification_inbox ON tm_notification(workspace_id,user_id,created_at DESC,id DESC);
CREATE INDEX tm_notification_unread ON tm_notification(workspace_id,user_id) WHERE read_at IS NULL;
CREATE INDEX tm_task_period_all_day ON tm_task(workspace_id,all_day_date) WHERE archived_at IS NULL;
CREATE INDEX tm_task_period_start ON tm_task(workspace_id,scheduled_start) WHERE archived_at IS NULL;
CREATE INDEX tm_task_period_due ON tm_task(workspace_id,due_date) WHERE archived_at IS NULL;
ALTER TABLE tm_notification ENABLE ROW LEVEL SECURITY;
ALTER TABLE tm_notification_preference ENABLE ROW LEVEL SECURITY;
