-- Optional project planning fields. Existing task/project IDs, dates and history stay intact.
ALTER TABLE tm_project
  ADD COLUMN manager_id text,
  ADD COLUMN status text NOT NULL DEFAULT 'Planning' CHECK(status IN ('Planning','In progress','On hold','Completed')),
  ADD COLUMN start_date date,
  ADD COLUMN target_date date,
  ADD COLUMN client_name text NOT NULL DEFAULT '' CHECK(length(client_name)<=160),
  ADD COLUMN site_address text NOT NULL DEFAULT '' CHECK(length(site_address)<=500),
  ADD COLUMN construction boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT tm_project_manager_workspace FOREIGN KEY(workspace_id,manager_id) REFERENCES tm_membership(workspace_id,user_id),
  ADD CONSTRAINT tm_project_date_order CHECK(start_date IS NULL OR target_date IS NULL OR target_date>=start_date);
ALTER TABLE tm_task
  ADD COLUMN phase text NOT NULL DEFAULT '' CHECK(length(phase)<=80),
  ADD COLUMN wbs text NOT NULL DEFAULT '' CHECK(wbs='' OR wbs ~ '^[0-9]{1,4}(\.[0-9]{1,4}){0,7}$');
CREATE UNIQUE INDEX tm_task_project_wbs ON tm_task(workspace_id,project_id,wbs) WHERE wbs<>'' AND archived_at IS NULL;
