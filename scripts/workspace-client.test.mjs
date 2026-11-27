import test from "node:test";
import assert from "node:assert/strict";
import { loadWorkspace, zonedInstant, taskMutation, plannedOnDate } from "../lib/workspace-client.ts";

test("planned work includes overnight intervals and excludes the midnight end day", () => {
  const task = { date: "2026-11-02", time: "23:00", endDate: "2026-11-03", endTime: "01:00" };
  assert.equal(plannedOnDate(task, "2026-11-02"), true);
  assert.equal(plannedOnDate(task, "2026-11-03"), true);
  assert.equal(plannedOnDate({ ...task, endTime: "00:00" }, "2026-11-03"), false);
  assert.equal(plannedOnDate({ ...task, time: "" }, "2026-11-03"), false);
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

test("client loads every page, maps real IDs, and ignores archived tasks", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const requests = [];
  const row = i => ({ id: `task-${i}`, title: `Task ${i}`, description: "", status: "To do", priority: "Low", assignee_id: "member", project_id: "project", due_date: "2026-11-03", all_day_date: "2026-11-02", scheduled_start: null, scheduled_end: null, archived_at: null, version: 1 });
  globalThis.fetch = async path => {
    requests.push(String(path));
    const url = new URL(path, "http://localhost");
    let data;
    if (url.pathname === "/api/workspace") data = { name: "Company", description: "", timezone: "Asia/Manila", week_starts_on: "Monday", version: 1, viewer: { role: "Member", userId: "member" } };
    else if (url.pathname.endsWith("directory")) data = { items: [{ user_id: "member", name: "Member", role: "Member", active: true }], nextCursor: null };
    else if (url.pathname.endsWith("projects")) data = { items: [{ id: "project", name: "Real project", description: "", archived_at: null, version: 2 }], nextCursor: null };
    else if (url.pathname.endsWith("tasks")) data = url.searchParams.has("cursor")
      ? { items: [row(101), { ...row(102), archived_at: "2026-11-02T00:00:00Z" }], nextCursor: null }
      : { items: Array.from({ length: 100 }, (_, i) => row(i + 1)), nextCursor: "task-100" };
    else throw new Error("Unexpected endpoint");
    return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  };
  const result = await loadWorkspace();
  assert.equal(result.tasks.length, 101);
  assert.equal(result.tasks[100].projectId, "project");
  assert.equal(result.tasks[100].project, "Real project");
  assert.equal(result.tasks[100].dueDate, "2026-11-03");
  assert.equal(result.directory.members[0].email, "");
  assert.ok(!requests.some(path => path.includes("/members")));
  assert.ok(requests.some(path => path.includes("cursor=task-100")));
});
