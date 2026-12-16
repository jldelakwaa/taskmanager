import { projectWbsNumbers,sortProjectTasks,taskDurationDays,overviewWork } from "../lib/workspace-client.ts";
import { groupTasksByPhase,taskOverdueDays,projectProgress,ganttDay, ganttRange, projectGanttRange } from "../lib/workspace-client.ts";
import { parsePeriod, formatPeriod } from "../lib/period-picker.ts";
import { snapTimelineMinute, timelineSelection } from "../lib/timeline-selection.ts";
import test from "node:test";
import { validateRichDocument, richTextPlainText, plainTextDocument } from "../lib/task-rich-text.mjs";
import { birthdaysOnDate } from "../lib/birthdays.ts";
import { calendarWeekLayout } from "../lib/calendar-layout.ts";
import assert from "node:assert/strict";
import { mergeProjectTasks, mergePeriodSnapshot, summarizeTasks, taskInPeriod, sortTaskRows, taskScheduleEnd, loadWorkspace, zonedInstant, taskMutation, plannedOnDate, taskDeadline, taskInMonth, rescheduleTask, taskOnCalendarDate, dayTimeline, dayTaskTime, applySavedTask, calendarReschedule, returnTaskToTodo } from "../lib/workspace-client.ts";
import { describeActivity } from "../lib/task-activity.mjs";
import { parseTasks, calendarDays } from "../lib/preview-tasks.ts";

test("standalone unscheduled preview tasks survive reload without sample fallback", () => {
  const task = { id: "standalone", title: "Standalone", description: "", project: "No project", assignee: "alex", date: "", time: "", status: "To do", priority: "Medium", endDate: "", dueDate: "" };
  assert.deepEqual(parseTasks(JSON.stringify([task])), [task]);
});

test("member checklist payloads preserve identity and history describes recorded checks", () => {
  const subtasks = [{ id: "first", title: "Inspect equipment", done: false }];
  const old = { version: 2, status: "To do", subtasks };
  const next = { ...old, subtasks: subtasks.map(item => ({ ...item, done: true })) };
  assert.deepEqual(taskMutation(next, old, "Asia/Manila", "Member"), { version: 2, status: "To do", subtasks: next.subtasks });
  assert.deepEqual(taskMutation(old, old, "Asia/Manila", "Member"), { version: 2, status: "To do" });
  const event = describeActivity({ id: "event", before_value: old, after_value: next });
  assert.equal(event.action, "Updated");
  assert.deepEqual(event.changes, [{ field: "subtasks", label: "Subtasks", kind: "checklist", before: "[ ] Inspect equipment", after: "[x] Inspect equipment" }]);
  assert.deepEqual(describeActivity({ id: "empty", before_value: {}, after_value: { subtasks: [] } }).changes, []);
});

test("deadlines use due dates, include held work, and exclude completed or undated tasks", () => {
  const today = "2026-12-02";
  assert.equal(taskDeadline({ status: "To do", dueDate: "2026-12-01" }, today), "overdue");
  assert.equal(taskDeadline({ status: "On Hold", dueDate: "2026-12-01" }, today), "overdue");
  assert.equal(taskDeadline({ status: "In progress", dueDate: today }, today), "today");
  assert.equal(taskDeadline({ status: "To do", dueDate: "2026-12-03" }, today), "upcoming");
  assert.equal(taskDeadline({ status: "Done", dueDate: "2026-12-01" }, today), "none");
  assert.equal(taskDeadline({ status: "To do" }, today), "none");
});

test("planned work includes overnight intervals and excludes the midnight end day", () => {
  const task = { date: "2026-11-02", time: "23:00", endDate: "2026-11-03", endTime: "01:00" };
  assert.equal(plannedOnDate(task, "2026-11-02"), true);
  assert.equal(plannedOnDate(task, "2026-11-03"), true);
  assert.equal(plannedOnDate({ ...task, endTime: "00:00" }, "2026-11-03"), false);
  assert.equal(plannedOnDate({ ...task, time: "" }, "2026-11-03"), true);
});

test("one end date supports all-day ranges and linked calendar scheduling", () => {
  const allDay = { date: "2026-12-10", time: "", endDate: "2026-12-12", dueDate: "2026-12-12", status: "To do" };
  assert.equal(plannedOnDate(allDay, "2026-12-11"), true);
  assert.equal(plannedOnDate(allDay, "2026-12-12"), true);
  assert.equal(plannedOnDate(allDay, "2026-12-13"), false);
  const moved = rescheduleTask(allDay, "2026-12-15", "duration");
  assert.equal(moved.endDate, "2026-12-17"); assert.equal(moved.dueDate, moved.endDate);
  const payload = taskMutation(moved, allDay, "Asia/Manila", "Admin");
  assert.equal(payload.projectId, null); assert.equal(payload.endDate, "2026-12-17"); assert.ok(!Object.hasOwn(payload, "dueDate"));
  const resized = rescheduleTask(allDay, "2026-12-14", "deadline");
  assert.equal(resized.endDate, resized.dueDate); assert.equal(resized.date, allDay.date);
  assert.throws(() => rescheduleTask(allDay, "2026-12-09", "deadline"), /End must/);
});

test("monthly tasks include scheduled spans, due work, carryover and unscheduled tasks without mixing historical completion", () => {
  const today = "2026-12-12";
  const task = { date: "2026-11-02", time: "", status: "Done", dueDate: "2026-11-03" };
  assert.equal(taskInMonth(task, "2026-12", today), false);
  assert.equal(taskInMonth(task, "2026-11", today), true);
  assert.equal(taskInMonth({ ...task, status: "On Hold" }, "2026-12", today), true);
  assert.equal(taskInMonth({ ...task, status: "On Hold" }, "2027-01", today), true);
  assert.equal(taskInMonth({ ...task, status: "On Hold", dueDate: "" }, "2027-01", today, false), false);
  assert.equal(taskInMonth({ ...task, status: "To do", dueDate: "2026-12-20" }, "2026-12", today), true);
  assert.equal(taskInMonth({ ...task, date: "", dueDate: "2027-02-01" }, "2026-12", today), true);
  assert.equal(taskInMonth({ ...task, date: "2027-01-10", dueDate: "" }, "2026-12", today), false);
  const span = { ...task, date: "2026-11-30", time: "23:00", endDate: "2026-12-01", endTime: "01:00", dueDate: "" };
  assert.equal(taskInMonth(span, "2026-12", today), true);
  assert.equal(taskInMonth({ ...span, endTime: "00:00" }, "2026-12", today), false);
  assert.equal(taskInMonth(span, "2026-13", today), false);
});

test("scheduling uses workspace timezone and rejects nonexistent local times", () => {
  assert.equal(zonedInstant("2026-11-02", "09:00", "Asia/Manila"), "2026-11-02T01:00:00.000Z");
  assert.equal(zonedInstant("2026-07-01", "09:00", "America/New_York"), "2026-07-01T13:00:00.000Z");
  assert.throws(() => zonedInstant("2026-03-08", "02:30", "America/New_York"), /does not exist/);
});

test("metadata edits preserve original timed interval; Member changes send status only", () => {
  const old = { id: "task", version: 4, title: "Original", description: "", project: "Project", projectId: "project", assignee: "member", priority: "Medium", status: "To do", date: "2026-11-02", time: "23:00", endDate: "2026-11-03", endTime: "01:00" };
  const edited = { ...old, title: "Renamed" };
  const payload = taskMutation(edited, old, "Asia/Manila", "Admin");
  assert.equal(payload.version, 4);
  assert.ok(!Object.hasOwn(payload, "scheduledStart"));
  assert.ok(!Object.hasOwn(payload, "scheduledEnd"));
  const scheduled = taskMutation(edited, undefined, "Asia/Manila", "Admin");
  assert.equal(scheduled.scheduledEnd, "2026-11-02T17:00:00.000Z");
  assert.deepEqual(taskMutation({ ...old, status: "Done" }, old, "Asia/Manila", "Member"), { version: 4, status: "Done" });
});

test("client loads one complete snapshot, maps real IDs, and ignores archived tasks", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const requests = [];
  const row = i => ({ id: `task-${i}`, title: `Task ${i}`, description: "", status: "To do", priority: "Low", assignee_id: "member", project_id: "project", due_date: "2026-11-03", all_day_date: "2026-11-02", scheduled_start: null, scheduled_end: null, archived_at: null, version: 1 });
  globalThis.fetch = async path => {
    requests.push(String(path));
    const url = new URL(path, "http://localhost");
    let data;
    if (url.pathname === "/api/workspace/snapshot") data = {
      workspace: { name: "Company", description: "", timezone: "Asia/Manila", week_starts_on: "Monday", version: 1, viewer: { role: "Member", userId: "member" } },
      members: [{ user_id: "member", name: "Member", role: "Member", active: true }],
      projects: [{ id: "project", name: "Real project", description: "", archived_at: null, version: 2 }],
      tasks: [...Array.from({ length: 101 }, (_, i) => row(i + 1)), { ...row(102), archived_at: "2026-11-02T00:00:00Z" }],
    };
    else throw new Error("Unexpected endpoint");
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  };
  const result = await loadWorkspace();
  assert.equal(result.tasks.length, 101);
  assert.equal(result.tasks[100].projectId, "project");
  assert.equal(result.tasks[100].project, "Real project");
  assert.equal(result.tasks[100].dueDate, "2026-11-03");
  assert.equal(result.directory.members[0].email, "");
  assert.deepEqual(requests, ["/api/workspace/snapshot"]);
});

test("calendar modes and rescheduling preserve status, duration, version and independent deadline", () => {
  const task = { id: "timed", version: 9, date: "2026-12-31", time: "23:00", endDate: "2027-01-01", endTime: "01:00", dueDate: "2027-01-05", status: "Done" };
  assert.equal(taskOnCalendarDate(task, "2027-01-01", "start"), false);
  assert.equal(taskOnCalendarDate(task, "2027-01-01", "duration"), true);
  assert.equal(taskOnCalendarDate(task, "2027-01-05", "deadline"), true);
  const moved = rescheduleTask(task, "2027-01-03", "duration", "2027-01-01");
  assert.equal(moved.date, "2027-01-02"); assert.equal(moved.endDate, "2027-01-03");
  assert.equal(moved.time, "23:00"); assert.equal(moved.endTime, "01:00");
  assert.equal(moved.status, "Done"); assert.equal(moved.version, 9); assert.equal(moved.dueDate, task.dueDate);
  assert.deepEqual(rescheduleTask(task, "2027-02-01", "deadline"), { ...task, dueDate: "2027-02-01" });
  assert.throws(() => rescheduleTask(task, "2027-02-30", "start"));
});

test("Member creation serializes task details while existing changes remain progress-only", () => {
  const task = { id: "new", title: "Own work", status: "To do", priority: "Low", assignee: "member", project: "No project", date: "2026-12-12", endDate: "2026-12-12", dueDate: "2026-12-12" };
  const result = taskMutation(task, undefined, "Asia/Manila", "Member");
  assert.equal(result.title, "Own work");
  assert.equal(result.assigneeId, "member");
  assert.equal(result.projectId, null);
  assert.equal(result.allDayDate, "2026-12-12");
});

const timed = (id, time, endTime, date = "2026-12-12", endDate = date) => ({ id, title: id, date, time, endTime, endDate, status: "To do", priority: "Medium" });
test("day timeline places overlapping tasks in separate lanes and reuses lanes at boundaries", () => {
  const slots = dayTimeline([timed("long", "09:00", "11:00"), timed("a", "09:30", "10:00"), timed("b", "10:00", "10:30"), timed("later", "12:00", "13:00")], "2026-12-12");
  assert.equal(slots[0].columns, 2);
  assert.notEqual(slots[0].column, slots[1].column);
  assert.equal(slots[1].column, slots[2].column);
  assert.equal(slots[3].columns, 1);
  assert.equal(slots[0].top, 540);
  assert.equal(slots[0].height, 120);
});
test("day timeline clips overnight work and excludes exclusive midnight endings and all-day tasks", () => {
  const tasks = [timed("overnight", "22:00", "02:00", "2026-12-11", "2026-12-12"), timed("midnight", "22:00", "00:00", "2026-12-11", "2026-12-12"), { ...timed("all", "", ""), endDate: "2026-12-14" }];
  const slots = dayTimeline(tasks, "2026-12-12");
  assert.equal(slots.length, 1);
  assert.equal(slots[0].start, 0); assert.equal(slots[0].end, 120);
  assert.equal(dayTaskTime(tasks[0], "2026-12-12"), "00:00–02:00");
  assert.equal(dayTaskTime(tasks[2], "2026-12-12"), "All day");
  assert.equal(dayTaskTime({ ...tasks[2], date: "" }, "2026-12-12"), "Due today");
});
test("short timeline tasks remain clickable without drawing over adjacent events", () => {
  const slots = dayTimeline([timed("short", "09:00", "09:05"), timed("next", "09:10", "09:15"), timed("late", "23:59", "00:00", "2026-12-12", "2026-12-13")], "2026-12-12");
  assert.equal(slots[0].height, 30);
  assert.notEqual(slots[0].column, slots[1].column);
  assert.ok(slots.every(slot => slot.top + slot.height <= 1440));
});

test("confirmed task responses replace draft IDs, preserve order, and keep canonical schedule/version", () => {
  const snapshot = { role: "Admin", userId: "admin", directory: { settings: { timezone: "Asia/Manila" }, members: [], projects: [{ id: "project", name: "Real project" }] }, tasks: [{ id: "old", version: 1, title: "Before" }, { id: "other", title: "Keep" }] };
  const row = { id: "old", title: "After", description: "", status: "To do", priority: "Low", assignee_id: "member", project_id: "project", due_date: "2026-12-12", all_day_date: null, scheduled_start: "2026-12-12T01:00:00Z", scheduled_end: "2026-12-12T02:00:00Z", archived_at: null, version: 2, subtasks: [] };
  const updated = applySavedTask(snapshot, row, "old");
  assert.equal(snapshot.tasks[0].title, "Before");
  assert.deepEqual(updated.tasks.map(task => task.id), ["old", "other"]);
  assert.equal(updated.tasks[0].version, 2);
  assert.equal(applySavedTask(updated, { ...row, version: 1 }, "old"), updated);
  assert.equal(updated.tasks[0].time, "09:00"); assert.equal(updated.tasks[0].endTime, "10:00");
  assert.equal(updated.tasks[0].project, "Real project");
  const created = applySavedTask(updated, { ...row, id: "server-id", project_id: null }, "draft-id");
  assert.deepEqual(created.tasks.map(task => task.id), ["old", "other", "server-id"]);
  assert.equal(created.tasks[2].project, "No project");
  assert.equal(applySavedTask(created, { ...row, archived_at: "2026-12-12" }, "old").tasks.length, 2);
  assert.equal(applySavedTask({ ...snapshot, role: "Member", userId: "someone-else" }, row, "old").tasks.length, 1);
});

test("calendar scheduling starts only To do work whose duration includes today", () => {
  const task = { id: "drag", title: "Drag", date: "2026-12-01", endDate: "2026-12-03", dueDate: "2026-12-03", time: "", status: "To do" };
  assert.equal(calendarReschedule(task, "2026-12-11", "duration", "2026-12-12").status, "In progress");
  assert.equal(calendarReschedule(task, "2026-12-13", "duration", "2026-12-12").status, "To do");
  assert.equal(calendarReschedule(task, "2026-12-01", "duration", "2026-12-12").status, "To do");
  for (const status of ["Done", "On Hold", "In progress"]) assert.equal(calendarReschedule({ ...task, status }, "2026-12-12", "start", "2026-12-12").status, status);
  assert.equal(calendarReschedule({ ...task, endDate: "", dueDate: "2026-12-05" }, "2026-12-12", "deadline", "2026-12-12").status, "To do");
  const midnight = { ...task, time: "23:00", endTime: "00:00", endDate: "2026-12-02" };
  assert.equal(calendarReschedule(midnight, "2026-12-11", "duration", "2026-12-12").status, "To do");
});

test("returning scheduled work to To do clears linked dates and preserves independent deadlines/checklists", () => {
  const task = { id: "return", status: "In progress", date: "2026-12-12", time: "09:00", endDate: "2026-12-12", endTime: "10:00", dueDate: "2026-12-12", version: 4, subtasks: [{ id: "step", title: "Step", done: true }] };
  const returned = returnTaskToTodo(task);
  assert.equal(returned.status, "To do");
  for (const key of ["date", "time", "endDate", "endTime", "dueDate"]) assert.equal(returned[key], "");
  assert.deepEqual(returned.subtasks, task.subtasks); assert.equal(returned.version, 4);
  assert.equal(task.status, "In progress");
  assert.equal(returnTaskToTodo({ ...task, dueDate: "2026-12-20" }).dueDate, "2026-12-20");
  assert.equal(returnTaskToTodo({ ...task, status: "Done" }).status, "To do");
});

const rangeTask = (id, date, endDate = date, time = "", endTime = "") => ({ id, title: id, date, endDate, time, endTime, dueDate: endDate, status: "To do", priority: "Low" });
test("month calendar uses one continuous segment for five-day tasks", () => {
  const week = calendarDays("2026-12-01").slice(0, 7).map(day => day.date);
  const segments = calendarWeekLayout([rangeTask("five", "2026-12-01", "2026-12-05")], week, plannedOnDate);
  assert.equal(segments.length, 1); assert.equal(segments[0].start, 2); assert.equal(segments[0].length, 5);
  assert.equal(segments[0].continuesBefore, false); assert.equal(segments[0].continuesAfter, false);
});
test("month ranges wrap at Sunday and Monday week boundaries without duplicate days", () => {
  for (const monday of [false, true]) {
    const days = calendarDays("2026-12-01", monday).map(day => day.date);
    const task = rangeTask("wrap", "2026-12-04", "2026-12-09");
    const first = calendarWeekLayout([task], days.slice(0, 7), plannedOnDate)[0];
    const second = calendarWeekLayout([task], days.slice(7, 14), plannedOnDate)[0];
    assert.equal(first.continuesAfter, true); assert.equal(second.continuesBefore, true);
    assert.equal(first.dates.length + second.dates.length, 6);
    assert.equal(new Set([...first.dates, ...second.dates]).size, 6);
  }
});
test("overlapping month bars occupy separate lanes while single-day tasks fill gaps", () => {
  const week = calendarDays("2026-12-01").slice(0, 7).map(day => day.date);
  const tasks = [rangeTask("a", "2026-12-01", "2026-12-05"), rangeTask("b", "2026-12-03", "2026-12-08"), rangeTask("single", "2026-12-01")];
  const rows = calendarWeekLayout(tasks, week, plannedOnDate);
  assert.notEqual(rows.find(row => row.task.id === "a").lane, rows.find(row => row.task.id === "b").lane);
  assert.equal(rows.find(row => row.task.id === "single").lane, rows.find(row => row.task.id === "b").lane);
  assert.deepEqual(calendarWeekLayout([...tasks].reverse(), week, plannedOnDate), rows);
});
test("month bars respect exclusive midnight endings and one-date calendar modes", () => {
  const week = calendarDays("2026-12-01").slice(0, 7).map(day => day.date);
  const midnight = rangeTask("midnight", "2026-12-02", "2026-12-03", "23:00", "00:00");
  const slot = calendarWeekLayout([midnight], week, plannedOnDate)[0];
  assert.deepEqual(slot.dates, ["2026-12-02"]); assert.equal(slot.spanning, false);
  for (const mode of ["start", "deadline"]) {
    const result = calendarWeekLayout([rangeTask("mode", "2026-12-01", "2026-12-05")], week, (task, date) => taskOnCalendarDate(task, date, mode));
    assert.equal(result[0].length, 1); assert.equal(result[0].spanning, false);
  }
});

test("rich descriptions preserve legacy text and reject unsafe nodes, attributes and excessive nesting", () => {
  const legacy=plainTextDocument("First line\nSecond line");assert.equal(richTextPlainText(validateRichDocument(legacy)),"First line\nSecond line");
  for(const doc of [{type:"doc",content:[{type:"paragraph",attrs:{onclick:"alert(1)"}}]},{type:"doc",content:[{type:"text",text:"Wrong structure"}]},{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"X",marks:[{type:"link",attrs:{href:"javascript:alert(1)"}}]}]}]}])assert.throws(()=>validateRichDocument(doc));
  assert.equal(richTextPlainText(validateRichDocument(plainTextDocument("<script>alert(1)</script>"))),"<script>alert(1)</script>");
  assert.throws(()=>validateRichDocument(plainTextDocument("x".repeat(20001))));
});
test("birthdays recur annually without years and hide inactive users or invalid leap dates", () => {
  const members=[{id:"a",name:"A",active:true,birthdayMonth:2,birthdayDay:29},{id:"inactive",name:"Inactive",active:false,birthdayMonth:2,birthdayDay:29},{id:"hidden",name:"Hidden",active:true}];
  assert.deepEqual(birthdaysOnDate(members,"2028-02-29").map(member=>member.id),["a"]);
  assert.deepEqual(birthdaysOnDate(members,"2032-02-29").map(member=>member.id),["a"]);
  assert.deepEqual(birthdaysOnDate(members,"2027-02-29"),[]);
  assert.deepEqual(birthdaysOnDate(members,"2028-03-01"),[]);
});

test("timeline selections snap to quarters, normalize reverse drags and carry midnight into the next date", () => {
  assert.equal(snapTimelineMinute(548,true),540);assert.equal(snapTimelineMinute(638),645);
  assert.equal(snapTimelineMinute(-50),0);assert.equal(snapTimelineMinute(2000),1440);assert.equal(snapTimelineMinute(1440,true),1425);
  assert.deepEqual(timelineSelection("2026-12-13",540,630),{date:"2026-12-13",endDate:"2026-12-13",time:"09:00",endTime:"10:30",start:540,end:630,label:"09:00–10:30"});
  assert.deepEqual(timelineSelection("2026-12-13",630,540),timelineSelection("2026-12-13",540,630));
  assert.equal(timelineSelection("2026-12-13",540,540).endTime,"10:00");
  assert.equal(timelineSelection("2026-12-31",1425,1440).endDate,"2027-01-01");assert.equal(timelineSelection("2026-12-31",1425,1425).endTime,"00:00");
  assert.equal(timelineSelection("2028-02-28",1380,1440).endDate,"2028-02-29");
});

test("period navigation accepts readable dates and ISO entry without coercing invalid dates", () => {
  assert.equal(formatPeriod("2026-12","month"),"December 2026");assert.equal(formatPeriod("2026-12-14","date"),"December 14, 2026");
  assert.equal(parsePeriod("December 2026","month"),"2026-12");assert.equal(parsePeriod("December 14, 2026","date"),"2026-12-14");
  assert.equal(parsePeriod("2026-12","month"),"2026-12");assert.equal(parsePeriod("2028-02-29","date"),"2028-02-29");assert.equal(parsePeriod("february 29 2028","date"),"2028-02-29");
  for(const date of ["February 29, 2027","2026-02-30","2026-13-01","February 31, 2026","12/14/2026","December","December 0, 2026"])assert.equal(parsePeriod(date,"date"),null);
  assert.equal(parsePeriod("2026-13","month"),null);assert.equal(parsePeriod("February 2026","month"),"2026-02");
});


test("schedule sorting follows displayed end dates and leaves undated tasks last", () => {
  const tasks = [
    { id: "late", title: "Late", endDate: "2026-12-20", dueDate: "2026-12-01", date: "2026-12-10", time: "09:00" },
    { id: "early", title: "Early", endDate: "2026-12-15", dueDate: "2026-12-30", date: "2026-12-10", time: "" },
    { id: "legacy", title: "Legacy", dueDate: "2026-12-18", date: "", time: "" },
    { id: "timed", title: "Timed", date: "2026-12-16", time: "09:00" },
    { id: "none", title: "None", date: "", time: "" },
  ];
  assert.equal(taskScheduleEnd(tasks[0]), "2026-12-20");
  assert.deepEqual(sortTaskRows(tasks, { key: "schedule", descending: false }).map(task => task.id), ["early", "timed", "legacy", "late", "none"]);
  assert.deepEqual(sortTaskRows(tasks, { key: "schedule", descending: true }).map(task => task.id), ["late", "legacy", "timed", "early", "none"]);
  assert.equal(tasks[0].id, "late");
});


test("period summaries stay accurate after optimistic task updates without downloading historical records", () => {
  const before={id:"task",version:1,title:"Carryover",description:"",projectId:"project",project:"Project",assignee:"member",date:"2020-01-01",endDate:"2020-01-01",dueDate:"2020-01-01",time:"",status:"To do",priority:"Low"};
  const summary=summarizeTasks([before],"2026-12","2026-12-14");
  assert.equal(summary.total,1);assert.equal(summary.projects.project.total,1);
  const snapshot={role:"Admin",userId:"admin",directory:{settings:{timezone:"Asia/Manila"},projects:[{id:"project",name:"Project"}],members:[]},tasks:[before],summary,summaries:{"2026-12":summary}};
  const row={id:"task",version:2,title:"Carryover",description:"",project_id:"project",assignee_id:"member",all_day_date:"2020-01-01",due_date:"2020-01-01",scheduled_start:null,scheduled_end:null,status:"Done",priority:"Low",archived_at:null,subtasks:[]};
  assert.equal(summary.projects.project.overdue,1);
  const next=applySavedTask(snapshot,row,"task");assert.equal(next.summaries["2026-12"].total,0);assert.equal(next.summaries["2026-12"].completed,0);assert.deepEqual(next.summaries["2026-12"].projects.project,{total:1,done:1,overdue:0});assert.deepEqual(next.summaries["2026-12"].members.member,{total:1,done:1});
  assert.equal(summary.total,1);assert.equal(summary.projects.project.done,0);
  assert.equal(taskInPeriod(before,{from:"2026-12-01",to:"2026-12-31",month:"2026-12"}),true);
  assert.equal(taskInPeriod({...before,status:"Done"},{from:"2026-12-01",to:"2026-12-31",month:"2026-12"}),false);
});

test("Overview previews follow the selected workload, prioritize oldest overdue work and omit completed or undated upcoming tasks",()=>{
  const base={description:"",project:"Project",assignee:"",date:"2026-12-20",endDate:"2026-12-20",time:"",status:"To do",priority:"Low"};
  const tasks=[
    {...base,id:"future",date:"2027-02-01",endDate:"2027-02-01"},
    {...base,id:"later",time:"10:00"}, {...base,id:"earlier",time:"09:00"},
    {...base,id:"carry",date:"2020-01-01",dueDate:"2020-01-02"},
    {...base,id:"overdue",dueDate:"2026-12-10"},
    {...base,id:"done",status:"Done",dueDate:"2026-12-01"},
    {...base,id:"unscheduled",date:"",endDate:""},
    {...base,id:"deadline",date:"",endDate:"",dueDate:"2026-12-17"},
    {...base,id:"ongoing",date:"2026-12-01",endDate:"2026-12-30",status:"In progress"},
  ];
  const work=overviewWork(tasks,"2026-12","2026-12-16");
  assert.deepEqual(work.overdue.map(task=>task.id),["carry","overdue"]);
  assert.deepEqual(work.upcoming.map(({task,date})=>[task.id,date]),[["ongoing","2026-12-16"],["deadline","2026-12-17"],["earlier","2026-12-20"],["later","2026-12-20"]]);
  assert.deepEqual(overviewWork(tasks,"2026-11","2026-12-16").upcoming.map(({task})=>task.id),["deadline"]);
});


test("period caches discard tasks and privileged totals on role, user or company changes", () => {
  const directory={settings:{companyId:"one",timezone:"Asia/Manila"},members:[],projects:[]};
  const prior={directory,role:"Admin",userId:"user",tasks:[{id:"private",version:1,assignee:"someone",date:"2020-01-01",endDate:"2020-01-01",status:"Done"}],summaries:{"2020-01":{total:10}}};
  const next={directory,role:"Member",userId:"user",tasks:[],period:{month:"2026-12",from:"2026-12-01",to:"2026-12-31"},summaries:{"2026-12":{total:0}}};
  assert.equal(mergePeriodSnapshot(prior,next),next);
  assert.equal(mergePeriodSnapshot(prior,{...next,role:"Admin",userId:"other"}).tasks.length,0);
  assert.equal(mergePeriodSnapshot(prior,{...next,role:"Admin",directory:{...directory,settings:{...directory.settings,companyId:"two"}}}).tasks.length,0);
  const same=mergePeriodSnapshot(prior,{...next,role:"Admin"});assert.equal(same.tasks.length,1);assert.equal(same.summaries["2020-01"].total,10);
});


test("complete project lists replace stale rows without losing other projects or newer saved versions", () => {
  const directory={settings:{companyId:"one",timezone:"Asia/Manila"},members:[],projects:[{id:"a",name:"A"},{id:"b",name:"B"}]};
  const base={id:"kept",version:3,title:"Newer",projectId:"a",project:"A",date:"2000-01-01",status:"Done",assignee:"admin"};
  const snapshot={directory,role:"Admin",userId:"admin",tasks:[base,{...base,id:"moved",version:1},{...base,id:"other",projectId:"b",project:"B"}]};
  const row={id:"kept",version:2,title:"Older",project_id:"a",assignee_id:"admin",description:"",status:"Done",priority:"Low",all_day_date:"2000-01-01",due_date:"2000-01-01",scheduled_start:null,scheduled_end:null,archived_at:null};
  const result=mergeProjectTasks(snapshot,"a",[row,{...row,id:"incoming",version:1},{...row,id:"wrong",project_id:"b"}]);
  assert.deepEqual(result.tasks.map(task=>task.id),["kept","other","incoming"]);assert.equal(result.tasks[0].title,"Newer");assert.deepEqual(result.loadedProjects,["a"]);assert.equal(snapshot.tasks.length,3);
  const empty=mergeProjectTasks(result,"a",[]);assert.deepEqual(empty.tasks.map(task=>task.id),["other"]);assert.deepEqual(empty.loadedProjects,["a"]);
});

test("Gantt uses inclusive UTC dates, preserves undated work and covers full project history",()=>{
  const base={date:"2024-02-28",endDate:"2024-03-01",dueDate:"",time:""};
  const range=ganttRange(base);assert.equal(range.end-range.start+1,3);
  assert.equal(ganttDay("2026-02-30"),null);assert.equal(ganttRange({...base,date:"",endDate:""}),null);
  assert.equal(ganttRange({...base,endDate:""}).startOnly,true);
  assert.equal(ganttRange({...base,date:""}).endOnly,true);
  const full=projectGanttRange([base,{...base,date:"2000-01-01",endDate:"2000-01-01"}],"2026-12-14");assert.equal(full.start,ganttDay("1999-12-31"));assert.equal(full.end,ganttDay("2024-03-02"));
});

test("construction ordering and progress keep task completion separate from checklist completion",()=>{
  const base={status:"To do",date:"2026-12-01",endDate:"2026-12-10",title:"Work",subtasks:[{id:"a",title:"Step",done:true}]};
  const tasks=[{...base,id:"a",wbs:"1.10"},{...base,id:"b",wbs:"1.2"},{...base,id:"c",wbs:"2",status:"Done",subtasks:[{id:"b",title:"Step",done:false}]},{...base,id:"d",wbs:"",endDate:"",date:""}];
  assert.deepEqual(sortTaskRows(tasks,{key:"wbs",descending:false}).map(task=>task.id),["b","a","c","d"]);
  assert.deepEqual(groupTasksByPhase([{id:"a",phase:"Site"},{id:"b",phase:"Finish"},{id:"c",phase:"Site"}]).map(task=>task.id),["a","c","b"]);
  assert.deepEqual(projectProgress(tasks,"2026-12-14"),{total:4,done:1,percent:25,checklistTotal:4,checklistDone:3,overdue:2});
  assert.equal(taskOverdueDays(tasks[0],"2026-12-14"),4);assert.equal(taskOverdueDays(tasks[0],"2026-12-10"),0);
});

test("project WBS is stable across filtering, reserves saved roots and sorts numeric decimals",()=>{
  const tasks=[{id:"b",wbs:"1.10"},{id:"c",wbs:"1.2"},{id:"d",wbs:"3"},{id:"a",wbs:""},{id:"e",wbs:""}];
  const numbers=projectWbsNumbers(tasks);assert.deepEqual(numbers,{a:"2",b:"1.10",c:"1.2",d:"3",e:"4"});
  assert.deepEqual(projectWbsNumbers([...tasks].reverse()),numbers);assert.equal(tasks[3].wbs,"");
  assert.deepEqual(sortProjectTasks(tasks,numbers).map(task=>task.id),["c","b","a","d","e"]);
  assert.equal(numbers[sortProjectTasks(tasks.filter(task=>task.id==="e"),numbers)[0].id],"4");
});
test("schedule duration uses inclusive calendar dates and exclusive midnight endings",()=>{
  const task={date:"2024-02-28",endDate:"2024-03-01",time:"",endTime:""};
  assert.equal(taskDurationDays(task),3);assert.equal(taskDurationDays({...task,date:"2024-03-01"}),1);
  assert.equal(taskDurationDays({...task,time:"08:00",endTime:"00:00"}),2);
  assert.equal(taskDurationDays({...task,date:""}),null);assert.equal(taskDurationDays({...task,endDate:"",dueDate:"2024-03-01"}),3);
  assert.equal(taskDurationDays({...task,endDate:"2024-02-27"}),null);assert.equal(taskDurationDays({...task,endDate:""}),null);
});
test("period refresh retains full project cache only for the same identity and clears project staleness after reload",()=>{
  const directory={settings:{companyId:"one"},projects:[{id:"a",name:"Old name"}]};
  const current={role:"Admin",userId:"admin",directory,tasks:[{id:"old",projectId:"a",project:"Old name",date:"2000-01-01",status:"Done"}],loadedProjects:["a"],staleProjects:["a"]};
  const next={role:"Admin",userId:"admin",directory:{...directory,projects:[{id:"a",name:"Renamed"}]},tasks:[],period:{from:"2026-12-01",to:"2026-12-31",month:"2026-12"}};
  const merged=mergePeriodSnapshot(current,next);assert.deepEqual(merged.loadedProjects,["a"]);assert.equal(merged.tasks[0].project,"Renamed");assert.deepEqual(merged.staleProjects,["a"]);
  assert.deepEqual(mergeProjectTasks(merged,"a",[]).staleProjects,[]);
  assert.equal(mergePeriodSnapshot(current,{...next,role:"Member"}).loadedProjects,undefined);
  assert.equal(mergePeriodSnapshot(current,{...next,directory:{...directory,settings:{companyId:"two"}}}).loadedProjects,undefined);
});
