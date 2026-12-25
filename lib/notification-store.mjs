import { randomUUID } from "node:crypto";
import { WorkspaceError } from "./workspace-errors.mjs";
import { membership, transaction } from "./workspace-store.mjs";

export async function emitTaskNotifications(db, actor, old, task) {
  if (!task.assignee_id || task.assignee_id === actor.user_id || task.archived_at) return;
  const assigned = !old || old.assignee_id !== task.assignee_id;
  const changed = old && ["scheduled_start", "scheduled_end", "all_day_date", "due_date"].some(key => String(old[key] ?? "") !== String(task[key] ?? ""));
  if (!assigned && !changed) return;
  await db.query(`INSERT INTO tm_notification(id,workspace_id,user_id,task_id,kind,event_key,title)
    SELECT $1,$2,$3,$4,$5,$6,$7 FROM tm_membership m
    LEFT JOIN tm_notification_preference p ON p.workspace_id=m.workspace_id AND p.user_id=m.user_id
    WHERE m.workspace_id=$2 AND m.user_id=$3 AND m.active AND m.removed_at IS NULL AND COALESCE(p.enabled,true)
    ON CONFLICT(workspace_id,user_id,task_id,kind,event_key) DO NOTHING`,
  [randomUUID(), actor.workspace_id, task.assignee_id, task.id, assigned ? "assigned" : "rescheduled", `version:${task.version}`, task.title]);
}

// Keep historical rows, but exclude superseded reminders from the inbox and both unread counts.
export function currentReminderSql(task) {
  return `(n.kind <> 'due' OR (${task}.status <> 'Done' AND ${task}.assignee_id=n.user_id
    AND n.event_key='due:' || ${task}.due_date::text))`;
}
const visible = `t.archived_at IS NULL AND ($3='Admin' OR t.assignee_id=$2) AND ${currentReminderSql("t")}`;

export async function readNotifications(pool, workspaceId, userId, query = {}) {
  if (Object.keys(query).some(key => !["cursor", "limit"].includes(key))) throw new WorkspaceError(400, "Unexpected query parameters.");
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new WorkspaceError(400, "Invalid page size.");
  if (query.cursor !== undefined && !/^[a-f0-9-]{36}$/i.test(query.cursor)) throw new WorkspaceError(400, "Invalid notification cursor.");
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId);
    const preferences = (await db.query("SELECT enabled,due_reminders FROM tm_notification_preference WHERE workspace_id=$1 AND user_id=$2", [workspaceId, userId])).rows[0] || { enabled: true, due_reminders: false };
    if (preferences.enabled && preferences.due_reminders) {
      await db.query(`INSERT INTO tm_notification(id,workspace_id,user_id,task_id,kind,event_key,title)
        SELECT md5(t.id::text || $2 || t.due_date::text)::uuid,$1,$2,t.id,'due','due:' || t.due_date::text,t.title
        FROM tm_task t JOIN tm_workspace w ON w.id=t.workspace_id
        WHERE t.workspace_id=$1 AND t.assignee_id=$2 AND t.archived_at IS NULL AND t.status<>'Done'
          AND t.due_date BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date AND (CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date + 1
        ON CONFLICT(workspace_id,user_id,task_id,kind,event_key) DO NOTHING`, [workspaceId, userId]);
    }
    const values = [workspaceId, userId, actor.role];
    let cursor = "";
    if (query.cursor) {
      values.push(query.cursor);
      cursor = `AND (n.created_at,n.id) < (SELECT created_at,id FROM tm_notification WHERE id=$4 AND workspace_id=$1 AND user_id=$2)`;
    }
    values.push(limit + 1);
    const rows = (await db.query(`SELECT n.*,t.all_day_date::text,t.scheduled_start,t.due_date::text
      FROM tm_notification n JOIN tm_task t ON t.id=n.task_id AND t.workspace_id=n.workspace_id
      WHERE n.workspace_id=$1 AND n.user_id=$2 AND ${visible} ${cursor}
      ORDER BY n.created_at DESC,n.id DESC LIMIT $${values.length}`, values)).rows;
    const unread = (await db.query(`SELECT count(*)::int AS count FROM tm_notification n JOIN tm_task t ON t.id=n.task_id AND t.workspace_id=n.workspace_id WHERE n.workspace_id=$1 AND n.user_id=$2 AND n.read_at IS NULL AND ${visible}`, [workspaceId, userId, actor.role])).rows[0].count;
    return { items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].id : null, unread, preferences };
  });
}

export async function updateNotifications(pool, workspaceId, userId, id, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new WorkspaceError(400, "Invalid notification change.");
  return transaction(pool, async db => {
    const actor = await membership(db, workspaceId, userId, "share");
    if (id) {
      if (!/^[a-f0-9-]{36}$/i.test(id) || Object.keys(body).length !== 1 || body.read !== true) throw new WorkspaceError(400, "Invalid notification change.");
      const row = (await db.query(`UPDATE tm_notification n SET read_at=COALESCE(n.read_at,now()) FROM tm_task t
        WHERE n.id=$4 AND n.workspace_id=$1 AND n.user_id=$2 AND t.id=n.task_id AND t.workspace_id=n.workspace_id AND ${visible} RETURNING n.id`, [workspaceId, userId, actor.role, id])).rows[0];
      if (!row) throw new WorkspaceError(404, "Notification not found.");
    } else if (body.readAll === true && Object.keys(body).length === 1) {
      await db.query("UPDATE tm_notification SET read_at=COALESCE(read_at,now()) WHERE workspace_id=$1 AND user_id=$2 AND read_at IS NULL", [workspaceId, userId]);
    } else {
      if (!Object.keys(body).length || Object.keys(body).some(key => !["enabled", "dueReminders"].includes(key) || typeof body[key] !== "boolean")) throw new WorkspaceError(400, "Invalid notification preferences.");
      await db.query(`INSERT INTO tm_notification_preference(workspace_id,user_id,enabled,due_reminders) VALUES($1,$2,COALESCE($3,true),COALESCE($4,false))
        ON CONFLICT(workspace_id,user_id) DO UPDATE SET enabled=COALESCE($3,tm_notification_preference.enabled),due_reminders=COALESCE($4,tm_notification_preference.due_reminders)`, [workspaceId, userId, body.enabled ?? null, body.dueReminders ?? null]);
    }
    return { saved: true };
  });
}
