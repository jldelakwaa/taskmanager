-- Existing projects retain their saved client and site snapshots.
ALTER TABLE tm_project
  ADD COLUMN client_id uuid,
  ADD CONSTRAINT tm_project_client_fk FOREIGN KEY (workspace_id, client_id)
    REFERENCES tm_resource (workspace_id, id);
