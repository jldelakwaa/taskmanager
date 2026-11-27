import { membership, transaction, WorkspaceError } from "./workspace-store.mjs";
import { describeActivity } from "./task-activity.mjs";

const fail = (status, message) => { throw new WorkspaceError(status, message); };
const uuid = value => typeof value === "string" && /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? value.toLowerCase() : fail(400, "Invalid task or project ID.");
const validDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) > 0
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export async function readActivity(pool, workspaceId, userId, kind, query = {}) {
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId, "share");
    const allowed = kind === "report" ? ["date", "userId", "projectId", "limit", "cursor"] : ["taskId", "limit", "cursor"];
    if (!["report", "history"].includes(kind) || Object.keys(query).some(key => !allowed.includes(key))) fail(400, "Unexpected report filters.");
    const limit = Number(query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, "Limit must be between 1 and 100.");
    if (query.cursor !== undefined && (typeof query.cursor !== "string" || !/^[1-9]\d{0,17}$/.test(query.cursor))) fail(400, "Invalid activity cursor.");
    const values = [workspaceId];
    let where = "a.workspace_id=$1";
    const timezone = (await db.query("SELECT timezone FROM tm_workspace WHERE id=$1", [workspaceId])).rows[0].timezone;
    if (kind === "report") {
      if (!validDate(query.date)) fail(400, "Choose a valid report date.");
      values.push(query.date, timezone);
      // Half-open local-day boundaries also handle 23/25-hour DST days. The
      // timestamp column is not wrapped in a function, preserving index use.
      where += " AND a.created_at >= ($2::date::timestamp AT TIME ZONE $3) AND a.created_at < (($2::date + 1)::timestamp AT TIME ZONE $3)";
      if (query.userId !== undefined && (typeof query.userId !== "string" || !query.userId.trim() || query.userId.length > 256)) fail(400, "Invalid report user.");
      if (actor.role === "Member" && query.userId !== undefined && query.userId !== userId) fail(403, "Members can report on their own activity only.");
      const selectedUser = actor.role === "Member" ? userId : query.userId;
      if (selectedUser) { values.push(selectedUser); where += ` AND a.actor_id=$${values.length}`; }
      if (query.projectId !== undefined) { values.push(uuid(query.projectId)); where += ` AND a.after_value->>'project_id'=$${values.length}`; }
    } else {
      const taskId = uuid(query.taskId);
      values.push(taskId);
      where += " AND a.task_id=$2";
      let visible = "SELECT 1 FROM tm_task t WHERE t.workspace_id=$1 AND t.id=$2";
      const visibleValues = [workspaceId, taskId];
      if (actor.role === "Member") {
        visibleValues.push(userId);
        visible += " AND (t.assignee_id=$3 OR EXISTS (SELECT 1 FROM tm_activity e WHERE e.workspace_id=t.workspace_id AND e.task_id=t.id AND e.actor_id=$3))";
        values.push(userId);
        // A former assignee may retain their own contributions, but cannot see
        // later changes by other people after the task moves out of their scope.
        where += " AND (t.assignee_id=$3 OR a.actor_id=$3)";
      }
      if (!(await db.query(visible, visibleValues)).rowCount) fail(404, "Task history is not available to your account.");
    }
    let summary = null;
    if (kind === "report") {
      summary = (await db.query(`SELECT count(*)::int AS events, count(DISTINCT a.task_id)::int AS tasks,
        count(DISTINCT a.task_id) FILTER (WHERE a.after_value->>'status'='Done' AND a.before_value->>'status' IS DISTINCT FROM 'Done')::int AS completed,
        count(DISTINCT a.task_id) FILTER (WHERE a.after_value->>'status'='In progress' AND a.before_value->>'status' IS DISTINCT FROM 'In progress')::int AS started,
        count(DISTINCT a.task_id) FILTER (WHERE a.after_value->>'status'='On Hold' AND a.before_value->>'status' IS DISTINCT FROM 'On Hold')::int AS on_hold,
        count(DISTINCT a.task_id) FILTER (WHERE a.before_value->>'status'='Done' AND a.after_value->>'status' IS DISTINCT FROM 'Done')::int AS reopened
        FROM tm_activity a JOIN tm_task t ON t.id=a.task_id AND t.workspace_id=a.workspace_id WHERE ${where}`, values)).rows[0];
    }
    if (query.cursor) { values.push(query.cursor); where += ` AND a.id < $${values.length}`; }
    values.push(limit + 1);
    const rows = (await db.query(`SELECT a.*, actor.name AS actor_name,
      bp.name AS before_project_name, ap.name AS after_project_name,
      bu.name AS before_assignee_name, au.name AS after_assignee_name
      FROM tm_activity a JOIN tm_task t ON t.id=a.task_id AND t.workspace_id=a.workspace_id
      JOIN "user" actor ON actor.id=a.actor_id
      LEFT JOIN tm_project bp ON bp.workspace_id=a.workspace_id AND bp.id::text=a.before_value->>'project_id'
      LEFT JOIN tm_project ap ON ap.workspace_id=a.workspace_id AND ap.id::text=a.after_value->>'project_id'
      LEFT JOIN "user" bu ON bu.id=a.before_value->>'assignee_id'
      LEFT JOIN "user" au ON au.id=a.after_value->>'assignee_id'
      WHERE ${where} ORDER BY a.id DESC LIMIT $${values.length}`, values)).rows;
    const items = rows.slice(0, limit).map(describeActivity);
    return { items, nextCursor: rows.length > limit ? items.at(-1).id : null, summary, timezone };
  });
}
