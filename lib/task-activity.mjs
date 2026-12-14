// Safe event DTOs: titles and changes come from recorded snapshots, never the
// task's current values. Names resolve by stable identity without exposing email.
const definitions = [
  ["phase", "Phase", "text"], ["wbs", "WBS", "text"],
  ["title", "Title", "text"], ["description", "Description", "text"],
  ["subtasks", "Subtasks", "checklist"],
  ["color", "Color", "text"],
  ["status", "Status", "text"], ["priority", "Priority", "text"],
  ["assignee_id", "Assignee", "person"], ["project_id", "Project", "project"],
  ["due_date", "Due date", "date"], ["all_day_date", "All-day date", "date"],
  ["scheduled_start", "Scheduled start", "timestamp"], ["scheduled_end", "Scheduled end", "timestamp"],
  ["archived_at", "Archive state", "archive"],
];

export function describeActivity(row) {
  const before = row.before_value;
  const after = row.after_value;
  const changes = [];
  function display(value, kind, side) {
    if (kind === "checklist") return value?.length ? value.map(item => `${item.done ? "[x]" : "[ ]"} ${item.title}`).join("\n") : null;
    if (kind === "archive") return value ? "Archived" : "Active";
    if (kind === "person") return value ? row[`${side}_assignee_name`] || "Former member" : "Unassigned";
    if (kind === "project") return value ? row[`${side}_project_name`] || "Former project" : null;
    if (value === undefined || value === null || value === "") return null;
    return kind === "date" ? String(value).slice(0, 10) : String(value);
  }
  for (const [field, label, kind] of definitions) {
    const old = before?.[field] ?? null;
    const next = after[field] ?? null;
    if (old === next || (kind === "checklist" && JSON.stringify(old ?? []) === JSON.stringify(next ?? [])) || (kind === "archive" && Boolean(old) === Boolean(next))) continue;
    const previousValue = before ? display(old, kind, "before") : null;
    const nextValue = display(next, kind, "after");
    if (previousValue === null && nextValue === null) continue;
    changes.push({ field, label, kind, before: previousValue, after: nextValue });
  }
  const statusChanged = before?.status !== after.status;
  const action = !before ? "Created" : before.status === "Done" && after.status !== "Done" ? "Reopened"
    : statusChanged && after.status === "Done" ? "Completed"
      : statusChanged && after.status === "In progress" ? "Started"
        : statusChanged && after.status === "On Hold" ? "Put on hold" : "Updated";
  return { id: String(row.id), taskId: row.task_id, title: after.title, actorId: row.actor_id,
    actorName: row.actor_name || "Former member", projectId: after.project_id,
    projectName: after.project_id ? row.after_project_name || "Former project" : "No project", status: after.status,
    at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at, action, changes };
}
