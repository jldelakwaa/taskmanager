import { WorkspaceError } from "./workspace-errors.mjs";

export function validatePeriodMonth(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new WorkspaceError(400, "Choose a valid month.");
  return value;
}

// SQL fragments below contain trusted identifiers only. User values stay in parameters.
export function taskPeriodSql(from, to, includeEarlier = "true") {
  const start = "COALESCE(t.all_day_date,(t.scheduled_start AT TIME ZONE w.timezone)::date)";
  const end = `COALESCE((t.scheduled_end AT TIME ZONE w.timezone)::date,t.due_date,${start})`;
  return `((t.all_day_date IS NULL AND t.scheduled_start IS NULL)
    OR t.due_date BETWEEN ${from} AND ${to}
    OR (${start} <= ${to} AND ${end} >= ${from} AND NOT (t.scheduled_end IS NOT NULL AND (t.scheduled_end AT TIME ZONE w.timezone)::date=${from} AND (t.scheduled_end AT TIME ZONE w.timezone)::time=TIME '00:00'))
    OR (${includeEarlier} AND t.status <> 'Done' AND ${start} < ${from})
    OR (${includeEarlier} AND t.status <> 'Done' AND t.due_date < (CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date AND (CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date BETWEEN ${from} AND ${to}))`;
}

export function summarySql() {
  const today = "(CURRENT_TIMESTAMP AT TIME ZONE w.timezone)::date";
  return `WITH visible AS (SELECT t.status,t.project_id,t.assignee_id,t.due_date,t.all_day_date,t.scheduled_start,t.scheduled_end FROM tm_task t WHERE t.workspace_id=w.id AND t.archived_at IS NULL AND (viewer.role='Admin' OR t.assignee_id=viewer.user_id)), selected AS (
    SELECT t.* FROM visible t WHERE ${taskPeriodSql("period.month_start", "(period.month_start + interval '1 month' - interval '1 day')::date")}
  ) SELECT jsonb_build_object(
    'month',to_char(period.month_start,'YYYY-MM'),'todayDate',${today}::text,
    'total',count(*)::int,'inProgress',count(*) FILTER(WHERE status='In progress')::int,
    'completed',count(*) FILTER(WHERE status='Done')::int,'onHold',count(*) FILTER(WHERE status='On Hold')::int,
    'overdue',count(*) FILTER(WHERE status<>'Done' AND due_date<${today})::int,
    'unassigned',count(*) FILTER(WHERE assignee_id IS NULL)::int,
    'today',count(*) FILTER(WHERE ((all_day_date<=${today} AND COALESCE(due_date,all_day_date)>=${today}) OR (scheduled_start < ((${today}+1)::timestamp AT TIME ZONE w.timezone) AND scheduled_end > (${today}::timestamp AT TIME ZONE w.timezone))))::int,
    'projects',COALESCE((SELECT jsonb_object_agg(id,counts) FROM (SELECT COALESCE(project_id::text,'') AS id,jsonb_build_object('total',count(*)::int,'done',count(*) FILTER(WHERE status='Done')::int,'overdue',count(*) FILTER(WHERE status<>'Done' AND due_date<${today})::int) AS counts FROM visible GROUP BY project_id) p),'{}'::jsonb),
    'members',COALESCE((SELECT jsonb_object_agg(id,counts) FROM (SELECT COALESCE(assignee_id,'') AS id,jsonb_build_object('total',count(*)::int,'done',count(*) FILTER(WHERE status='Done')::int) AS counts FROM visible GROUP BY assignee_id) m),'{}'::jsonb)
  ) FROM selected`;
}
