import type { Task, Status, Priority } from "./preview-tasks";
import type { AccessRole, Directory } from "./workspace-directory";

export class WorkspaceRequestError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export async function workspaceRequest<T>(path = "", method = "GET", body?: unknown, signal?: AbortSignal, expectedCompanyId?: string): Promise<T> {
  const companyId = expectedCompanyId ?? (typeof document !== "undefined"
    ? document.querySelector(".workspace-app")?.getAttribute("data-company-id") : null);
  const response = await fetch(`/api/workspace${path}`, {
    method, credentials: "same-origin", cache: "no-store", signal,
    headers: { ...(body===undefined?{}:{"Content-Type":"application/json"}), ...(companyId?{"X-Company-ID":companyId}:{}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  if (response.status === 403 && result.code === "PASSWORD_CHANGE_REQUIRED" && typeof window !== "undefined")
    window.location.replace("/set-password");
  if (!response.ok) throw new WorkspaceRequestError(response.status, result.message || "Unable to complete this request.");
  return result as T;
}

export function plannedOnDate(task: Task, date: string) {
  if (!task.date) return false;
  if (!task.time) return task.date <= date && date <= (task.endDate || task.date);
  const end = task.endDate || task.date;
  return task.date <= date && date <= end && !(date === end && task.endTime === "00:00");
}

export function taskDeadline(task: Pick<Task, "status" | "dueDate">, today: string) {
  if (task.status === "Done" || !task.dueDate) return "none";
  return task.dueDate < today ? "overdue" : task.dueDate === today ? "today" : "upcoming";
}

/** Month navigation preserves unscheduled work and overdue carryover in the current month. */
export function taskInMonth(task: Task, month: string, today: string, includeEarlierUnfinished = true) {
  const period = month.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return false;
  if (!task.date) return true;
  if (includeEarlierUnfinished && task.status !== "Done" && task.date < `${period}-01`) return true;
  if (includeEarlierUnfinished && period === today.slice(0, 7) && taskDeadline(task, today) === "overdue") return true;
  if (task.dueDate?.slice(0, 7) === period) return true;
  const start = `${period}-01`;
  const next = new Date(`${start}T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const limit = next.toISOString().slice(0, 10);
  const end = task.endDate || task.date;
  return task.date < limit && (end > start || (end === start && !(task.time && task.endTime === "00:00")));
}

export type CalendarDateMode = "start" | "duration" | "deadline";
export function taskOnCalendarDate(task: Task, date: string, mode: CalendarDateMode) {
  return mode === "deadline" ? task.dueDate === date : mode === "start" ? task.date === date : plannedOnDate(task, date);
}
export function rescheduleTask(task: Task, target: string, mode: CalendarDateMode, source = task.date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target) || !Number.isFinite(Date.parse(target)) || new Date(target).toISOString().slice(0, 10) !== target) throw new Error("Choose a valid date.");
  const linkedEnd = !!task.endDate && task.endDate === task.dueDate;
  if (mode === "deadline") {
    if (linkedEnd && task.date && (target < task.date || (target === task.date && task.time && task.endTime && task.endTime <= task.time))) throw new Error("End must be after start.");
    return { ...task, dueDate: target, ...(linkedEnd ? { endDate: target } : {}) };
  }
  if (!task.date) return { ...task, date: target, time: "", endDate: "", endTime: "" };
  const delta = (Date.parse(target) - Date.parse(source)) / 86400000;
  const shift = (date: string) => new Date(Date.parse(date) + delta * 86400000).toISOString().slice(0, 10);
  return { ...task, date: shift(task.date), endDate: task.endDate ? shift(task.endDate) : "", ...(linkedEnd ? { dueDate: shift(task.endDate!) } : {}) };
}

/** Starting scheduled work today moves only To do tasks into progress. */
export function calendarReschedule(task: Task, target: string, mode: CalendarDateMode, today: string, source = task.date): Task {
  const after = rescheduleTask(task, target, mode, source);
  return mode !== "deadline" && after.status === "To do" && plannedOnDate(after, today) ? { ...after, status: "In progress" } : after;
}

/** Returning work to the queue clears its schedule while retaining legacy deadlines. */
export function returnTaskToTodo(task: Task): Task {
  return { ...task, status: "To do", date: "", time: "", endDate: "", endTime: "", ...(task.endDate && task.endDate === task.dueDate ? { dueDate: "" } : {}) };
}

export type TaskSort = { key: "priority" | "deadline" | "schedule" | "title" | "wbs"; descending: boolean } | null;
export function taskScheduleEnd(task: Pick<Task, "endDate" | "dueDate" | "date" | "time">) {
  return task.endDate || task.dueDate || (task.time ? task.date : "");
}

export function sortTaskRows(tasks: Task[], sort: TaskSort) {
  if (!sort) return tasks;
  const rank = { High: 0, Medium: 1, Low: 2 };
  return [...tasks].sort((a, b) => {
    if(sort.key === "wbs") {
      if(!a.wbs && b.wbs) return 1;if(a.wbs && !b.wbs) return -1;
      return (a.wbs || "").localeCompare(b.wbs || "",undefined,{numeric:true}) * (sort.descending ? -1 : 1) || a.title.localeCompare(b.title);
    }
    if (sort.key === "title") return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }) * (sort.descending ? -1 : 1);
    const aDate = sort.key === "schedule" ? taskScheduleEnd(a) : a.dueDate || "";
    const bDate = sort.key === "schedule" ? taskScheduleEnd(b) : b.dueDate || "";
    if (sort.key !== "priority") { if (!aDate && bDate) return 1; if (aDate && !bDate) return -1; }
    const comparison = sort.key === "priority" ? rank[a.priority] - rank[b.priority] : aDate.localeCompare(bDate);
    return comparison ? comparison * (sort.descending ? -1 : 1) : a.title.localeCompare(b.title);
  });
}

function zonedParts(instant: string | Date, timezone: string) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant)).map(part => [part.type, part.value]));
}
export function zonedInstant(date: string, time: string, timezone: string) {
  const desired = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(desired)) throw new Error("Choose a valid scheduled date and time.");
  let guess = desired;
  for (let attempt = 0; attempt < 4; attempt++) {
    const p = zonedParts(new Date(guess), timezone);
    const actual = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    if (actual === desired) return new Date(guess).toISOString();
    guess += desired - actual;
  }
  throw new Error("This local time does not exist in the workspace timezone. Choose another time.");
}

export type TaskPeriod = { month: string; from: string; to: string };
export type TaskCounts = { total: number; done: number; overdue?: number };
export type WorkspaceSummary = { month: string; todayDate: string; total: number; inProgress: number; completed: number; onHold: number; overdue: number; unassigned: number; today: number; projects: Record<string, TaskCounts>; members: Record<string, TaskCounts> };
export function workspaceToday(timezone = "Asia/Manila") {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(part => [part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function taskInPeriod(task: Task, period: TaskPeriod) {
  return !task.date || !!task.dueDate && task.dueDate >= period.from && task.dueDate <= period.to || task.date <= period.to && (task.endDate || task.date) >= period.from || task.status !== "Done" && task.date < period.from;
}
export function summarizeTasks(tasks: Task[], month: string, today: string): WorkspaceSummary {
  const result: WorkspaceSummary = { month, todayDate: today, total: 0, inProgress: 0, completed: 0, onHold: 0, overdue: 0, unassigned: 0, today: 0, projects: {}, members: {} };
  for (const task of tasks.filter(task => taskInMonth(task,month,today))) {
    result.total++;result.inProgress += Number(task.status === "In progress");result.completed += Number(task.status === "Done");result.onHold += Number(task.status === "On Hold");result.overdue += Number(taskDeadline(task,today) === "overdue");result.unassigned += Number(!task.assignee);result.today += Number(plannedOnDate(task,today));
  }
  for (const task of tasks) {
    for (const [collection,key] of [[result.projects,task.projectId || task.project || ""],[result.members,task.assignee]] as const) { const counts = collection[key] ??= { total: 0, done: 0 };counts.total++;counts.done += Number(task.status === "Done");if(collection===result.projects) counts.overdue=(counts.overdue || 0)+Number(taskDeadline(task,today)==="overdue"); }
  }
  return result;
}
/** Use the same month/carryover scope as the summary, even after other views load. */
export function overviewWork(tasks: Task[], month: string, today: string) {
  const open = tasks.filter(task => task.status !== "Done" && taskInMonth(task, month, today));
  const overdue = open.filter(task => taskDeadline(task, today) === "overdue").sort((a, b) => a.dueDate!.localeCompare(b.dueDate!) || a.id.localeCompare(b.id));
  const upcoming = open.filter(task => taskDeadline(task, today) !== "overdue").map(task => ({task, date: task.date >= today ? task.date : plannedOnDate(task, today) ? today : task.dueDate && task.dueDate >= today ? task.dueDate : ""})).filter(item => item.date).sort((a, b) => a.date.localeCompare(b.date) || a.task.time.localeCompare(b.task.time) || a.task.id.localeCompare(b.task.id));
  return {overdue, upcoming};
}
function updateSummary(summary: WorkspaceSummary, before: Task | undefined, after: Task | undefined) {
  const previous = summarizeTasks(before ? [before] : [],summary.month,summary.todayDate),next = summarizeTasks(after ? [after] : [],summary.month,summary.todayDate);
  const result = { ...summary, projects: { ...summary.projects }, members: { ...summary.members } };
  for (const key of ["total","inProgress","completed","onHold","overdue","unassigned","today"] as const) result[key] = Math.max(0,summary[key] - previous[key] + next[key]);
  for (const group of ["projects","members"] as const) for (const id of new Set([...Object.keys(previous[group]),...Object.keys(next[group])])) result[group][id] = { total: Math.max(0,(summary[group][id]?.total || 0) - (previous[group][id]?.total || 0) + (next[group][id]?.total || 0)),done: Math.max(0,(summary[group][id]?.done || 0) - (previous[group][id]?.done || 0) + (next[group][id]?.done || 0)),...(group==="projects" ? {overdue:Math.max(0,(summary[group][id]?.overdue || 0)-(previous[group][id]?.overdue || 0)+(next[group][id]?.overdue || 0))} : {}) };
  return result;
}

type WorkspaceRow = { id?: string; slug?: string; logo_url?: string | null; owner_user_id?: string; name: string; description: string; timezone: string; week_starts_on: "Sunday" | "Monday"; version: number; viewer: { userId: string; role: AccessRole } };
type MemberRow = { birthday_month?: number; birthday_day?: number; user_id: string; name: string; email?: string; role: AccessRole; active: boolean; version?: number };
type ProjectRow = { manager_id?: string | null; status?: import("./workspace-directory").Project["status"]; start_date?: string | null; target_date?: string | null; client_name?: string; site_address?: string; construction?: boolean; id: string; name: string; description: string; archived_at: string | null; version: number };
export type TaskRow = { dispatch?: Task["dispatch"]; occurrences?: TaskRow[]; phase?: string; wbs?: string; color?: Task["color"]; description_doc?: Task["descriptionDoc"]; id: string; title: string; description: string; subtasks?: Task["subtasks"]; status: Status; priority: Priority; assignee_id: string | null; project_id: string | null; due_date: string | null; all_day_date: string | null; scheduled_start: string | null; scheduled_end: string | null; archived_at: string | null; version: number };
export type WorkspaceSnapshot = { directory: Directory; tasks: Task[]; role: AccessRole; userId: string; loadedProjects?: string[]; staleProjects?: string[]; period?: TaskPeriod; summary?: WorkspaceSummary; summaries?: Record<string, WorkspaceSummary>; notificationUnread?: number };
export type WorkspacePayload = { workspace: WorkspaceRow; members: MemberRow[]; projects: ProjectRow[]; tasks: TaskRow[]; period?: TaskPeriod; summary?: WorkspaceSummary; notificationUnread?: number };

export async function loadWorkspace(month?: string): Promise<WorkspaceSnapshot> {
  return mapWorkspaceSnapshot(await workspaceRequest<WorkspacePayload>(`/snapshot${month ? `?month=${encodeURIComponent(month)}` : ""}`));
}

export function mapWorkspaceSnapshot({ workspace, members, projects, tasks: rows, period, summary, notificationUnread }: WorkspacePayload): WorkspaceSnapshot {
  const directory: Directory = {
    settings: { companyId:workspace.id,slug:workspace.slug,logoUrl:workspace.logo_url||"",ownerUserId:workspace.owner_user_id,name: workspace.name, description: workspace.description, timezone: workspace.timezone, weekStartsOn: workspace.week_starts_on, version: workspace.version },
    members: members.map((row, index) => ({ id: row.user_id, name: row.name, birthdayMonth: row.birthday_month, birthdayDay: row.birthday_day, email: row.email ?? "", role: row.role, accessRole: row.role, active: row.active, version: row.version,
      initials: row.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase(), color: ["blue", "purple", "orange"][index % 3] })),
    projects: projects.map(row => ({managerId:row.manager_id || "",status:row.status || "Planning",startDate:row.start_date?.slice(0,10) || "",targetDate:row.target_date?.slice(0,10) || "",clientName:row.client_name || "",siteAddress:row.site_address || "",construction:row.construction || false,id: row.id, name: row.name, description: row.description, archived: Boolean(row.archived_at), version: row.version })),
  };
  const tasks = rows.filter(row => !row.archived_at).map(row => mapTaskRow(row, directory));
  return { directory, tasks, role: workspace.viewer.role, userId: workspace.viewer.userId, ...(period ? { period } : {}), ...(summary ? { summary, summaries: { [summary.month]: summary } } : {}), ...(notificationUnread !== undefined ? { notificationUnread } : {}) };
}

/** Cached periods belong to one company/user/role scope. Never retain privileged data after a scope change. */
export function mergePeriodSnapshot(current: WorkspaceSnapshot | null, next: WorkspaceSnapshot): WorkspaceSnapshot {
  if (!current || current.role !== next.role || current.userId !== next.userId || current.directory.settings.companyId !== next.directory.settings.companyId) return next;
  const returned=new Map(next.tasks.map(task => [task.id,task]));
  const tasks=current.tasks.filter(task => !next.period || !taskInPeriod(task,next.period) || returned.has(task.id));
  const merged=new Map(tasks.map(task => [task.id,task]));
  for (const task of next.tasks) if ((merged.get(task.id)?.version || 0) <= (task.version || 0)) merged.set(task.id,task);
  return {...next,tasks:[...merged.values()].filter(task => next.role === "Admin" || task.assignee === next.userId).map(task=>task.projectId ? {...task,project:next.directory.projects.find(project=>project.id===task.projectId)?.name || task.project} : task),summaries:{...current.summaries,...next.summaries},loadedProjects:next.role === "Admin" ? current.loadedProjects : undefined,staleProjects:next.role === "Admin" ? current.staleProjects : undefined};
}

/** Replace one complete project list while preserving other projects and newer saved rows. */
export function mergeProjectTasks(snapshot: WorkspaceSnapshot, projectId: string, rows: TaskRow[]): WorkspaceSnapshot {
  const received=new Map(rows.filter(row => !row.archived_at && row.project_id === projectId).map(row => [row.id,mapTaskRow(row,snapshot.directory)]));
  const merged=new Map(snapshot.tasks.filter(task => task.projectId !== projectId || received.has(task.id)).map(task => [task.id,task]));
  for(const task of received.values()) if((merged.get(task.id)?.version || 0)<=(task.version || 0)) merged.set(task.id,task);
  return {...snapshot,tasks:[...merged.values()].filter(task => snapshot.role === "Admin" || task.assignee === snapshot.userId),staleProjects:snapshot.staleProjects?.filter(id=>id!==projectId),loadedProjects:[...new Set([...(snapshot.loadedProjects || []),projectId])]};
}

/** Map the authoritative mutation response using the same rules as initial load. */
export function mapTaskRow(row: TaskRow, directory: Directory): Task {
  const start = row.scheduled_start ? zonedParts(row.scheduled_start, directory.settings.timezone || "Asia/Manila") : null;
  const end = row.scheduled_end ? zonedParts(row.scheduled_end, directory.settings.timezone || "Asia/Manila") : null;
  return { dispatch:row.dispatch ?? null, phase:row.phase || "",wbs:row.wbs || "",id: row.id, title: row.title, description: row.description, descriptionDoc: row.description_doc ?? null, color: row.color ?? "blue", subtasks: row.subtasks ?? [], status: row.status, priority: row.priority,
    assignee: row.assignee_id ?? "", projectId: row.project_id ?? undefined, project: row.project_id ? directory.projects.find(project => project.id === row.project_id)?.name ?? "Project" : "No project",
    date: row.all_day_date ?? (start ? `${start.year}-${start.month}-${start.day}` : ""), time: start ? `${start.hour}:${start.minute}` : "", endTime: end ? `${end.hour}:${end.minute}` : "", endDate: end ? `${end.year}-${end.month}-${end.day}` : row.due_date ?? "",
    dueDate: row.due_date ?? "", version: row.version, scheduledStart: row.scheduled_start, scheduledEnd: row.scheduled_end };
}

export function applySavedTask(snapshot: WorkspaceSnapshot, row: TaskRow, previousId: string): WorkspaceSnapshot {
  const existing = snapshot.tasks.find(task => task.id === row.id);
  if (existing?.version !== undefined && existing.version > row.version) return snapshot;
  const previousIndex = snapshot.tasks.findIndex(task => task.id === previousId || task.id === row.id);
  const tasks = snapshot.tasks.filter(task => task.id !== previousId && task.id !== row.id);
  if (!row.archived_at && (snapshot.role === "Admin" || row.assignee_id === snapshot.userId)) {
    tasks.splice(previousIndex < 0 ? tasks.length : Math.min(previousIndex, tasks.length), 0, mapTaskRow(row, snapshot.directory));
  }
  const after = tasks.find(task => task.id === row.id);
  const summaries = snapshot.summaries ? Object.fromEntries(Object.entries(snapshot.summaries).map(([month, summary]) => [month,updateSummary(summary,existing,after)])) : undefined;
  return { ...snapshot, tasks, ...(summaries ? { summaries, summary: snapshot.summary ? summaries[snapshot.summary.month] : undefined } : {}) };
}

export function taskMutation(task: Task, old: Task | undefined, timezone: string, role: AccessRole) {
  const checklist = JSON.stringify(task.subtasks ?? []) !== JSON.stringify(old?.subtasks ?? []) ? { subtasks: task.subtasks ?? [] } : {};
  if (role === "Member" && old) return { version: task.version, status: task.status, ...checklist };
  const scheduleChanged = !old || old.date !== task.date || old.time !== task.time || old.endTime !== task.endTime || old.endDate !== task.endDate;
  const schedule = !scheduleChanged ? {} : task.date && task.time ? {
    scheduledStart: zonedInstant(task.date, task.time, timezone),
    scheduledEnd: zonedInstant(task.endDate || task.date, task.endTime || task.time, timezone), allDayDate: null,
  } : { scheduledStart: null, scheduledEnd: null, allDayDate: task.date || null };
  const finishChanged = !old || task.endDate !== old.endDate || task.dueDate !== old.dueDate;
  const finish = !finishChanged ? {} : task.endDate === task.dueDate || task.dueDate === undefined
    ? { endDate: task.endDate || null } : { dueDate: task.dueDate || null };
  return {
    ...(role==="Admin" && JSON.stringify(task.dispatch ?? null)!==JSON.stringify(old?.dispatch ?? null) ? {dispatch:task.dispatch ?? null} : {}),
    ...(role==="Admin" && !old && task.repeat ? {repeat:task.repeat} : {}),
    version: task.version, title: task.title, description: task.description, descriptionDoc: task.descriptionDoc, color: task.color || "blue", status: role === "Member" && !old ? "To do" : task.status, priority: task.priority,
    phase:task.phase || "",wbs:task.wbs || "",projectId: task.projectId || null, assigneeId: task.assignee || null, ...finish, ...schedule, ...checklist };
}

/** Clip timed work to a local calendar day and allocate lanes by visible overlap. */
export function dayTimeline(tasks: Task[], date: string) {
  const minutes = (time: string) => { const [hours, mins] = time.split(":").map(Number); return hours * 60 + mins; };
  const slots = tasks.filter(task => task.time && plannedOnDate(task, date)).map(task => {
    const start = task.date === date ? minutes(task.time) : 0;
    const end = (task.endDate || task.date) === date ? minutes(task.endTime || task.time) : 1440;
    const top = Math.min(start, 1410);
    return { task, start, end, top, height: Math.max(end - top, 30), column: 0, columns: 1 };
  }).filter(slot => slot.end > slot.start).sort((a, b) => a.top - b.top || b.end - a.end || a.task.id.localeCompare(b.task.id));
  let group: typeof slots = [], lanes: number[] = [], groupEnd = -1;
  const finish = () => { for (const slot of group) slot.columns = lanes.length; group = []; lanes = []; };
  for (const slot of slots) {
    if (slot.top >= groupEnd) finish();
    let lane = lanes.findIndex(end => end <= slot.top);
    if (lane < 0) lane = lanes.length;
    slot.column = lane;
    lanes[lane] = slot.top + slot.height;
    groupEnd = Math.max(...lanes);
    group.push(slot);
  }
  finish();
  return slots;
}

export function dayTaskTime(task: Task, date: string) {
  if (!plannedOnDate(task, date)) return "Due today";
  if (!task.time) return "All day";
  return `${task.date === date ? task.time : "00:00"}–${(task.endDate || task.date) === date ? task.endTime || task.time : "24:00"}`;
}

const DAY=86400000;
export function ganttDay(value: string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===value ? time / DAY : null;
}
export function ganttRange(task: Task) {
  const start=ganttDay(task.date),end=ganttDay(taskScheduleEnd(task));
  if(start===null && end===null) return null;
  const from=start ?? end!;
  return {start:from,end:Math.max(from,end ?? from),startOnly:end===null,endOnly:start===null};
}
export function projectGanttRange(tasks: Task[],today: string) {
  const ranges=tasks.map(ganttRange).filter(value=>value!==null);
  const start=ranges.length ? Math.min(...ranges.map(value=>value.start))-1 : ganttDay(today)!-1;
  const end=ranges.length ? Math.max(...ranges.map(value=>value.end))+1 : start+14;
  return {start,end,days:end-start+1};
}
export function ganttDate(day: number) {return new Date(day*DAY).toISOString().slice(0,10);}

export function taskOverdueDays(task: Task,today: string) {
  const end=ganttDay(taskScheduleEnd(task)),now=ganttDay(today);
  return task.status === "Done" || end===null || now===null ? 0 : Math.max(0,now-end);
}
export function projectProgress(tasks: Task[],today: string) {
  const done=tasks.filter(task=>task.status === "Done").length;
  const checks=tasks.flatMap(task=>task.subtasks || []);
  return {total:tasks.length,done,percent:tasks.length ? Math.round(done/tasks.length*100) : 0,checklistTotal:checks.length,checklistDone:checks.filter(item=>item.done).length,overdue:tasks.filter(task=>taskOverdueDays(task,today)>0).length};
}

/** Keep phase blocks in the order established by the selected task ordering. */
export function groupTasksByPhase(tasks: Task[]) {
  const groups=new Map<string,Task[]>();
  for(const task of tasks) {const key=task.phase || "";const group=groups.get(key) || [];group.push(task);groups.set(key,group);}
  return [...groups.values()].flat();
}

/** Display-only numbers for legacy tasks: reserve saved roots and use stable IDs for the rest. */
export function projectWbsNumbers(tasks: Task[]): Record<string,string> {
  const numbers: Record<string,string>={};
  const roots=new Set(tasks.filter(task=>task.wbs).map(task=>Number(task.wbs!.split(".")[0])));
  let next=1;
  for(const task of [...tasks].sort((a,b)=>a.id.localeCompare(b.id))) {
    if(task.wbs) {numbers[task.id]=task.wbs;continue;}
    while(roots.has(next)) next++;
    numbers[task.id]=String(next);roots.add(next++);
  }
  return numbers;
}
export function sortProjectTasks(tasks: Task[],numbers: Record<string,string>) {
  return [...tasks].sort((a,b)=>(numbers[a.id] || a.wbs || "").localeCompare(numbers[b.id] || b.wbs || "",undefined,{numeric:true}) || a.id.localeCompare(b.id));
}
/** Construction duration is inclusive calendar days; midnight timed ends stay exclusive. */
export function taskDurationDays(task: Task) {
  const start=ganttDay(task.date),end=ganttDay(taskScheduleEnd(task));
  if(start===null || end===null || end<start) return null;
  return Math.max(1,end-start+1-(task.time && task.endTime==="00:00" && end>start ? 1 : 0));
}
