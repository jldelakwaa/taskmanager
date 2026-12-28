import { validateRichDocument, richTextPlainText } from "./task-rich-text.mjs";
import { randomUUID } from "node:crypto";
import { WorkspaceError } from "./workspace-errors.mjs";

function check(ok, message, status = 400) {
  if (!ok) throw new WorkspaceError(status, message);
}
function field(value, max = 160, required = false) {
  check(
    typeof (value ?? "") === "string" && (value || "").trim().length <= max,
    "Check dispatch field lengths.",
  );
  const result = (value || "").trim();
  check(!required || result, "Complete all required dispatch fields.");
  return result;
}
function key(id) {
  check(
    typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id),
    "Select an existing record.",
  );
  return id;
}
function site(value) {
  return { site: field(value?.site, 500), contact: field(value?.contact), phone: field(value?.phone, 60) };
}
export async function readSchedule(db, workspace, date) {
  check(
    typeof date === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date),
    "Choose a valid date.",
  );
  const resources = (
    await db.query(
      "SELECT id,kind,name,details,active,version FROM tm_resource WHERE workspace_id=$1 ORDER BY name,id",
      [workspace],
    )
  ).rows;
  const range = `WITH day AS (SELECT $2::date::timestamp AT TIME ZONE timezone AS start_at,
    ($2::date+1)::timestamp AT TIME ZONE timezone AS end_at FROM tm_workspace WHERE id=$1)`;
  const bookings = (
    await db.query(
      range +
        ` SELECT b.id,b.resource_id,b.task_id,b.starts_at,b.ends_at,b.reason,t.title
    FROM day, tm_booking b LEFT JOIN tm_task t ON t.id=b.task_id AND t.workspace_id=b.workspace_id
    WHERE b.workspace_id=$1 AND b.starts_at<day.end_at AND b.ends_at>day.start_at ORDER BY b.starts_at`,
      [workspace, date],
    )
  ).rows;
  const jobs = (
    await db.query(
      range +
        ` SELECT t.id,t.title,t.scheduled_start,t.scheduled_end,t.dispatch,p.name AS project,u.name AS assignee
    FROM day, tm_task t LEFT JOIN tm_project p ON p.id=t.project_id AND p.workspace_id=t.workspace_id
    LEFT JOIN "user" u ON u.id=t.assignee_id
    WHERE t.workspace_id=$1 AND t.archived_at IS NULL AND t.dispatch IS NOT NULL
    AND t.scheduled_start<day.end_at AND t.scheduled_end>day.start_at ORDER BY t.scheduled_start,t.title`,
      [workspace, date],
    )
  ).rows;
  return { resources, bookings, jobs };
}

// All writers hold the same company row lock as task creation and rescheduling.
// Half-open intervals allow a new booking at the previous return time.
async function reserve(db, workspace, resource, start, end, taskId, reason = "") {
  const conflict = (
    await db.query(
      `SELECT r.name,COALESCE(t.title,b.reason) AS reason FROM tm_booking b
    JOIN tm_resource r ON r.workspace_id=b.workspace_id AND r.id=b.resource_id
    LEFT JOIN tm_task t ON t.workspace_id=b.workspace_id AND t.id=b.task_id
    WHERE b.workspace_id=$1 AND b.resource_id=$2 AND b.starts_at<$4 AND b.ends_at>$3 LIMIT 1`,
      [workspace, resource, start, end],
    )
  ).rows[0];
  if (conflict)
    throw new WorkspaceError(
      422,
      conflict.name + " is already booked for " + conflict.reason + ". Choose another time or resource.",
    );
  const id = randomUUID();
  await db.query(
    "INSERT INTO tm_booking(workspace_id,id,resource_id,task_id,starts_at,ends_at,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)",
    [workspace, id, resource, taskId, start, end, reason],
  );
  return id;
}
export async function saveResource(db, actor, id, body) {
  const workspace = actor.workspace_id;
  check(body && typeof body === "object" && !Array.isArray(body), "Check the record.");
  let target = id || randomUUID(),
    action = "resource.saved";
  if (body.action === "release") {
    check(
      id &&
        (
          await db.query("DELETE FROM tm_booking WHERE workspace_id=$1 AND id=$2 AND task_id IS NULL", [
            workspace,
            key(id),
          ])
        ).rowCount,
      "Unavailable period not found.",
      404,
    );
    action = "booking.released";
  } else if (body.action === "block") {
    const start = new Date(body.start),
      end = new Date(body.end);
    check(
      !id && typeof body.start === "string" && typeof body.end === "string" && start < end,
      "Choose a valid unavailable period.",
    );
    check(
      (
        await db.query(
          "SELECT id FROM tm_resource WHERE workspace_id=$1 AND id=$2 AND kind<>'client' AND active",
          [workspace, key(body.resource)],
        )
      ).rowCount,
      "Choose an active worker or vehicle.",
    );
    target = await reserve(db, workspace, body.resource, start, end, null, field(body.reason, 160, true));
    action = "booking.blocked";
  } else {
    const previous =
      id &&
      (await db.query("SELECT * FROM tm_resource WHERE workspace_id=$1 AND id=$2", [workspace, key(id)]))
        .rows[0];
    check(!id || previous, "Record not found.", 404);
    check(!id || previous.version === body.version, "Record changed. Refresh before editing.", 409);
    const kind = body.kind,
      d = body.details;
    check(
      ["person", "vehicle", "client"].includes(kind) &&
        (!previous || previous.kind === kind) &&
        d &&
        typeof d === "object" &&
        typeof body.active === "boolean",
      "Choose a valid category.",
    );
    const details = { notes: field(d.notes, 500) };
    if (kind === "person") {
      let skillsDoc;
      if (d.skillsDoc != null) {
        try {
          skillsDoc = validateRichDocument(d.skillsDoc);
        } catch {
          throw new WorkspaceError(400, "Invalid skills formatting.");
        }
      }
      Object.assign(details, {
        position: field(d.position),
        skills: field(skillsDoc ? richTextPlainText(skillsDoc) : d.skills, 300),
        ...(skillsDoc ? { skillsDoc } : {}),
        member: field(d.member, 256),
        driver: d.driver === true,
      });
      if (details.member && details.member !== previous?.details.member)
        check(
          (
            await db.query(
              "SELECT user_id FROM tm_membership WHERE workspace_id=$1 AND user_id=$2 AND active AND removed_at IS NULL",
              [workspace, details.member],
            )
          ).rowCount,
          "Choose an active company member.",
        );
    } else if (kind === "vehicle") {
      Object.assign(details, { plate: field(d.plate, 40, true).toUpperCase(), type: field(d.type) });
    } else {
      check(Array.isArray(d.sites) && d.sites.length <= 30, "Use up to 30 client sites.");
      Object.assign(details, { email: field(d.email, 254), sites: d.sites.map(site) });
    }
    if (previous && (!body.active || (previous.details.driver && !details.driver))) {
      const booked = await db.query(
        `SELECT b.id FROM tm_booking b JOIN tm_task t ON t.id=b.task_id AND t.workspace_id=b.workspace_id
        WHERE b.workspace_id=$1 AND b.resource_id=$2 AND b.ends_at>now() AND ($3::boolean OR t.dispatch->>'driverId'=$4 OR (t.dispatch->'drivers') @> jsonb_build_array(jsonb_build_object('id',$4::text))) LIMIT 1`,
        [workspace, id, !body.active, id],
      );
      check(!booked.rowCount, "Reassign upcoming dispatches before changing availability.", 422);
    }
    const args = [workspace, target, kind, field(body.name, 160, true), JSON.stringify(details), body.active];
    await db.query(
      id
        ? "UPDATE tm_resource SET kind=$3,name=$4,details=$5,active=$6,version=version+1 WHERE workspace_id=$1 AND id=$2"
        : "INSERT INTO tm_resource(workspace_id,id,kind,name,details,active) VALUES($1,$2,$3,$4,$5,$6)",
      args,
    );
  }
  await db.query(
    "INSERT INTO tm_audit(workspace_id,actor_id,action,target_id,details) VALUES($1,$2,$3,$4,'{}')",
    [workspace, actor.user_id, action, target],
  );
  return { id: target };
}

// Older task snapshots used a single driverId and vehicleId.
function selectionIds(rows, legacyId) {
  if (rows === undefined) return legacyId ? [key(legacyId)] : [];
  check(Array.isArray(rows) && rows.length <= 50, "Select up to 50 entries per group.");
  const ids = rows.map((item) => key(item?.id));
  check(new Set(ids).size === ids.length, "Choose each driver or vehicle only once.");
  return ids;
}

export async function syncDispatch(db, task, input) {
  const { workspace_id: workspace, id, scheduled_start: start, scheduled_end: end } = task;
  await db.query("DELETE FROM tm_booking WHERE workspace_id=$1 AND task_id=$2", [workspace, id]);
  check(
    input === null || (input && typeof input === "object" && !Array.isArray(input)),
    "Check the dispatch details.",
  );
  let dispatch = null;
  if (input && !task.archived_at) {
    check(start && end, "Set a start time for clock-in and an end time for return.");
    const times = (
      await db.query(
        `SELECT to_char($2::timestamptz AT TIME ZONE timezone,'YYYY-MM-DD HH24:MI') AS a,
      to_char($3::timestamptz AT TIME ZONE timezone,'YYYY-MM-DD HH24:MI') AS b FROM tm_workspace WHERE id=$1`,
        [workspace, start, end],
      )
    ).rows[0];
    check(
      times.a.slice(0, 10) === times.b.slice(0, 10),
      "Use one dispatch per day. Split overnight jobs into separate tasks.",
    );
    const departure = field(input.departure, 5),
      arrival = field(input.arrival, 5),
      completion = field(input.completion, 5);
    const steps = [times.a.slice(11), departure, arrival, completion, times.b.slice(11)].filter(Boolean);
    check(
      steps.every((time, i) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time) && (!i || time >= steps[i - 1])),
      "Keep clock-in, departure, arrival, completion and return in order.",
    );
    check(Array.isArray(input.crew) && input.crew.length <= 50, "Choose up to 50 crew members.");
    const crew = input.crew.map((item) => ({ id: key(item?.id), role: field(item.role, 80) }));
    check(new Set(crew.map((item) => item.id)).size === crew.length, "Choose each worker only once.");
    const driverIds = selectionIds(input.drivers, input.driverId);
    const vehicleIds = selectionIds(input.vehicles, input.vehicleId);
    const ids = new Set([...crew.map((item) => item.id), ...driverIds, ...vehicleIds]);
    const all = [...ids];
    if (input.clientId) all.push(key(input.clientId));
    const rows = (
      await db.query("SELECT * FROM tm_resource WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND active", [
        workspace,
        all,
      ])
    ).rows;
    const get = (id, kind) => {
      const row = rows.find((r) => r.id === id && r.kind === kind);
      check(row, "A selected record is unavailable. Refresh the dispatch details.");
      return row;
    };
    const client = input.clientId ? get(input.clientId, "client").name : field(input.client);
    const drivers = driverIds.map((id) => {
      const driver = get(id, "person");
      check(driver.details.driver, "Choose a qualified driver.");
      return { id, name: driver.name };
    });
    const vehicles = vehicleIds.map((id) => {
      const vehicle = get(id, "vehicle");
      return { id, name: vehicle.name + " · " + vehicle.details.plate };
    });
    for (const worker of crew) worker.name = get(worker.id, "person").name;
    for (const resource of ids) await reserve(db, workspace, resource, start, end, id);
    dispatch = {
      ...site(input),
      clientId: input.clientId || "",
      client,
      crew,
      drivers,
      vehicles,
      departure,
      arrival,
      completion,
    };
  } else if (task.archived_at) dispatch = task.dispatch;
  await db.query("UPDATE tm_task SET dispatch=$3 WHERE workspace_id=$1 AND id=$2", [
    workspace,
    id,
    dispatch ? JSON.stringify(dispatch) : null,
  ]);
  task.dispatch = dispatch;
}

// Materialize a bounded series within the original transaction. PostgreSQL shifts
// local wall times from the first date, so month ends never drift into March.
export async function repeatTask(db, actor, body, first, save) {
  const { frequency, count } = body.repeat || {};
  check(
    ["daily", "weekly", "monthly"].includes(frequency) &&
      Number.isInteger(count) &&
      count >= 2 &&
      count <= 26,
    "Use 2 to 26 occurrences.",
  );
  check(
    (first.scheduled_start || first.all_day_date) &&
      !body.wbs &&
      first.status === "To do" &&
      !first.archived_at,
    "Repeat a scheduled To do task without a WBS number.",
  );
  const dates = (
    await db.query(
      `WITH shifts AS (SELECT timezone, CASE $2::text WHEN 'monthly' THEN make_interval(months=>n)
    WHEN 'weekly' THEN make_interval(days=>7*n) ELSE make_interval(days=>n) END AS step
    FROM tm_workspace CROSS JOIN generate_series(1,$3::int-1) n WHERE id=$1)
    SELECT (($4::timestamptz AT TIME ZONE timezone + step) AT TIME ZONE timezone) AS start_at,
    (($5::timestamptz AT TIME ZONE timezone + step) AT TIME ZONE timezone) AS end_at,
    ($6::date+step)::date::text AS day,($7::date+step)::date::text AS due FROM shifts ORDER BY step`,
      [
        actor.workspace_id,
        frequency,
        count,
        first.scheduled_start,
        first.scheduled_end,
        first.all_day_date,
        first.due_date,
      ],
    )
  ).rows;
  const copies = [];
  for (const date of dates) {
    const copy = {
      ...body,
      repeat: undefined,
      scheduledStart: date.start_at?.toISOString() ?? null,
      scheduledEnd: date.end_at?.toISOString() ?? null,
      allDayDate: date.day,
      dueDate: date.due,
      endDate: undefined,
      subtasks: first.subtasks.map((item) => ({ ...item, id: randomUUID(), done: false })),
    };
    try {
      copies.push(await save(db, actor, null, copy, {id:first.series_id, position:copies.length+2}));
    } catch (error) {
      if (error instanceof WorkspaceError)
        throw new WorkspaceError(error.status, "Occurrence " + (copies.length + 2) + ": " + error.message);
      throw error;
    }
  }
  return { ...first, occurrences: copies };
}
