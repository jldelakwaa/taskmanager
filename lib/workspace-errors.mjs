export class WorkspaceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
