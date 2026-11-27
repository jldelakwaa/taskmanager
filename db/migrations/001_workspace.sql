CREATE TABLE tm_workspace (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  week_starts_on text NOT NULL DEFAULT 'Sunday' CHECK (week_starts_on IN ('Sunday', 'Monday')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tm_membership (
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  user_id text NOT NULL REFERENCES "user"(id),
  role text NOT NULL CHECK (role IN ('Admin', 'Manager', 'Member')),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX tm_membership_user ON tm_membership(user_id, workspace_id) WHERE active;

CREATE TABLE tm_project (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);
CREATE UNIQUE INDEX tm_project_name ON tm_project(workspace_id, lower(regexp_replace(trim(name), '\s+', ' ', 'g')));

CREATE TABLE tm_task (
  id uuid PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  project_id uuid NOT NULL,
  assignee_id text,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 240),
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'To do' CHECK (status IN ('To do', 'In progress', 'Done', 'On Hold')),
  priority text NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  due_date date,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  all_day_date date,
  completed_at timestamptz,
  archived_at timestamptz,
  created_by text NOT NULL REFERENCES "user"(id),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  FOREIGN KEY (workspace_id, project_id) REFERENCES tm_project(workspace_id, id),
  FOREIGN KEY (workspace_id, assignee_id) REFERENCES tm_membership(workspace_id, user_id),
  CHECK ((scheduled_start IS NULL) = (scheduled_end IS NULL)),
  CHECK (scheduled_end > scheduled_start),
  CHECK (all_day_date IS NULL OR scheduled_start IS NULL),
  CHECK ((status = 'Done') = (completed_at IS NOT NULL))
);
CREATE INDEX tm_task_workspace ON tm_task(workspace_id, id);
CREATE INDEX tm_task_assignee ON tm_task(workspace_id, assignee_id, id);
CREATE INDEX tm_task_project ON tm_task(workspace_id, project_id, id);
CREATE INDEX tm_task_status ON tm_task(workspace_id, status, id);
CREATE INDEX tm_task_schedule ON tm_task(workspace_id, scheduled_start);
CREATE INDEX tm_task_due ON tm_task(workspace_id, due_date);

CREATE TABLE tm_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  task_id uuid NOT NULL,
  actor_id text NOT NULL REFERENCES "user"(id),
  event_type text NOT NULL,
  before_value jsonb,
  after_value jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, task_id) REFERENCES tm_task(workspace_id, id)
);
CREATE INDEX tm_activity_day ON tm_activity(workspace_id, created_at, id);
CREATE INDEX tm_activity_task ON tm_activity(workspace_id, task_id, id);

CREATE TABLE tm_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES tm_workspace(id),
  actor_id text NOT NULL REFERENCES "user"(id),
  action text NOT NULL,
  target_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tm_audit_workspace ON tm_audit(workspace_id, created_at, id);
