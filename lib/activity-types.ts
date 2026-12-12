export type ActivityChange = { field: string; label: string; kind: string; before: string | null; after: string | null };
export type TaskActivity = { id: string; taskId: string; title: string; actorId: string; actorName: string; projectId: string | null; projectName: string; status: string; at: string; action: string; changes: ActivityChange[] };
export type ActivitySummary = { events: number; tasks: number; completed: number; started: number; on_hold: number; reopened: number };
export type ActivityPage = { items: TaskActivity[]; nextCursor: string | null; summary: ActivitySummary | null; timezone?: string };
