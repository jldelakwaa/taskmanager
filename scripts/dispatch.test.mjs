import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { migrateWorkspace } from "./migrate-workspace.mjs";
import { bootstrapWorkspace, mutateRecord, listRecords, readSeries } from "../lib/workspace-store.mjs";
test("dispatch checks access, resources, intervals and atomic recurrence", async () => {
  const db = await PGlite.create();
  const query = async (sql, args) => {
    const result =
      args === undefined && sql.includes(";") ? (await db.exec(sql)).at(-1) : await db.query(sql, args);
    return { rows: result.rows || [], rowCount: result.affectedRows || result.rows?.length || 0 };
  };
  const pool = { query, connect: async () => ({ query, release() {} }) };
  const save = (resource, id, body, user = "admin", company = "one") =>
    mutateRecord(pool, company, user, resource, id, body);
  const rejected = (status) => (error) => error.status === status;
  try {
    await db.exec(
      `CREATE TABLE "user"(id text PRIMARY KEY,name text NOT NULL,email text NOT NULL,"emailVerified" boolean NOT NULL DEFAULT true,"createdAt" timestamptz NOT NULL DEFAULT now());CREATE TABLE "account"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id),"providerId" text,"accessToken" text);CREATE TABLE "session"(id text PRIMARY KEY,"userId" text REFERENCES "user"(id));INSERT INTO "user"(id,name,email) VALUES('admin','Admin','admin@example.test'),('member','Member','member@example.test'),('other','Other','other@example.test');`,
    );
    await migrateWorkspace(pool, true);
    await bootstrapWorkspace(pool, "admin", "one");
    await bootstrapWorkspace(pool, "other", "two");
    await query("INSERT INTO tm_membership(workspace_id,user_id,role) VALUES('one','member','Member')");

    const resource = async (kind, name, details) =>
      (await save("resources", null, { kind, name, details, active: true })).id;
    const person = await resource("person", "Worker", {});
    const driver = await resource("person", "Driver", { driver: true });
    const vehicle = await resource("vehicle", "Van", { plate: "APV-123" });
    const client = await resource("client", "Client", { sites: [{ site: "Plant" }] });
    const day = (date) => listRecords(pool, "one", "admin", "resources", { date });
    const dispatch = {
      crew: [{ id: person, role: "Lead" }],
      driverId: driver,
      vehicleId: vehicle,
      clientId: client,
      departure: "08:15",
      arrival: "09:30",
      completion: "16:00",
    };
    const operations=await listRecords(pool,"one","admin","operations");
    assert.ok(operations.workers>=2 && operations.drivers>=1 && operations.vehicles>=1);
    await assert.rejects(listRecords(pool,"one","member","operations"),rejected(403));
    const job = {
      title: "Service",
      scheduledStart: "2027-01-31T00:00:00Z",
      scheduledEnd: "2027-01-31T09:00:00Z",
      dispatch,
    };
    await assert.rejects(
      listRecords(pool, "one", "member", "resources", { date: "2027-01-31" }),
      rejected(403),
    );
    await assert.rejects(save("tasks", null, job, "member"), rejected(403));
    await assert.rejects(save("tasks", null, job, "other", "two"), rejected(400));
    await assert.rejects(
      save("tasks", null, { ...job, dispatch: { ...dispatch, driverId: person } }),
      rejected(400),
    );
    await assert.rejects(
      save("tasks", null, { ...job, dispatch: { ...dispatch, arrival: "07:00" } }),
      rejected(400),
    );
    const block = await save("resources", null, {
      action: "block",
      resource: vehicle,
      start: "2027-02-28T01:00:00Z",
      end: "2027-02-28T02:00:00Z",
      reason: "Maintenance",
    });
    const recurring = { ...job, repeat: { frequency: "monthly", count: 3 } };
    await assert.rejects(save("tasks", null, recurring), rejected(422));
    assert.equal((await day("2027-01-31")).jobs.length, 0);
    await save("resources", block.id, { action: "release" });
    const example=await save("tasks",null,{...job,scheduledStart:"2029-03-01T00:00:00Z",scheduledEnd:"2029-03-01T09:00:00Z",repeat:{frequency:"daily",count:4}});
    const [second,third,fourth]=example.occurrences;
    assert.ok(example.series_id && second.series_id===example.series_id);
    await assert.rejects(readSeries(pool,"one","member",example.id),rejected(403));
    await assert.rejects(readSeries(pool,"two","other",example.id),rejected(404));
    const stale=await readSeries(pool,"one","admin",second.id);
    await save("tasks",third.id,{version:third.version,status:"Done"});
    await assert.rejects(save("tasks",second.id,{version:second.version,seriesVersions:stale,title:"Stale"}),rejected(409));
    const seriesVersions=await readSeries(pool,"one","admin",second.id);
    assert.deepEqual(seriesVersions.map(row=>row.id),[second.id,fourth.id]);
    const move={version:second.version,seriesVersions,title:"Rescheduled",scheduledStart:"2029-03-02T00:10:00Z",scheduledEnd:"2029-03-02T10:00:00Z",allDayDate:null};
    const overlap=await save("resources",null,{action:"block",resource:vehicle,start:"2029-03-04T09:30:00Z",end:"2029-03-04T10:30:00Z",reason:"Maintenance"});
    await assert.rejects(save("tasks",second.id,move),rejected(422));
    assert.equal((await day("2029-03-02")).jobs[0].title,job.title);
    await save("resources",overlap.id,{action:"release"});
    const changed=await save("tasks",second.id,move);
    assert.equal(changed.occurrences[0].scheduled_start.toISOString(),"2029-03-04T00:10:00.000Z");
    assert.equal((await day("2029-03-01")).jobs[0].title,job.title);
    assert.equal((await day("2029-03-03")).jobs[0].title,job.title);
    assert.equal((await day("2029-03-04")).jobs[0].title,"Rescheduled");
    const task = await save("tasks", null, recurring);
    assert.equal(task.occurrences.length, 2);
    for (const date of ["2027-01-31", "2027-02-28", "2027-03-31"]) {
      const data = await day(date);
      assert.equal(data.bookings.length, 3);
      assert.equal(data.jobs[0].dispatch.crew[0].name, "Worker");
    }
    for (const d of [
      { crew: dispatch.crew },
      { crew: [], driverId: driver },
      { crew: [], vehicleId: vehicle },
    ])
      await assert.rejects(save("tasks", null, { ...job, dispatch: d }), rejected(422));
    await assert.rejects(
      save("resources", null, {
        action: "block",
        resource: person,
        start: job.scheduledStart,
        end: job.scheduledEnd,
        reason: "Leave",
      }),
      rejected(422),
    );
    await save("resources", null, {
      action: "block",
      resource: person,
      start: job.scheduledEnd,
      end: "2027-01-31T10:00:00Z",
      reason: "Leave",
    });
    await assert.rejects(
      save("tasks", task.id, { version: task.version, scheduledEnd: "2027-01-31T09:30:00Z" }),
      rejected(422),
    );
    assert.equal((await day("2027-01-31")).bookings.length, 4);
    await save("tasks", task.id, { version: task.version, dispatch: null });
    assert.equal((await day("2027-01-31")).bookings.length, 1);
    const feb = task.occurrences[0];
    const archived = await save("tasks", feb.id, { version: feb.version, archived: true });
    assert.equal((await day("2027-02-28")).bookings.length, 0);
    const unavailable = await save("resources", null, {
      action: "block",
      resource: driver,
      start: "2027-02-27T16:00:00Z",
      end: "2027-03-01T16:00:00Z",
      reason: "Leave",
    });
    assert.equal((await day("2027-03-01")).bookings.length, 1);
    await assert.rejects(
      save("tasks", feb.id, { version: archived.version, archived: false }),
      rejected(422),
    );
    await save("resources", unavailable.id, { action: "release" });
    await save("tasks", feb.id, { version: archived.version, archived: false });
    assert.equal((await day("2027-02-28")).bookings.length, 3);
    const driver2 = await resource("person", "Second driver", { driver: true });
    const vehicle2 = await resource("vehicle", "Truck", { plate: "ABC 1234" });
    const all = {
      crew: [
        { id: driver, role: "Lead" },
        { id: person, role: "QA" },
      ],
      drivers: [{ id: driver }, { id: driver2 }],
      vehicles: [{ id: vehicle }, { id: vehicle2 }],
    };
    const multi = {
      ...job,
      scheduledStart: "2099-02-01T00:00:00Z",
      scheduledEnd: "2099-02-01T09:00:00Z",
      dispatch: all,
    };
    await assert.rejects(
      save("tasks", null, { ...multi, dispatch: { ...all, drivers: [{ id: driver }, { id: driver }] } }),
      rejected(400),
    );
    await assert.rejects(
      save("tasks", null, { ...multi, dispatch: { ...all, drivers: [{ id: driver }, { id: person }] } }),
      rejected(400),
    );
    const assigned = await save("tasks", null, multi);
    assert.equal((await day("2099-02-01")).bookings.length, 5);
    assert.equal(assigned.dispatch.drivers[1].name, "Second driver");
    assert.match(assigned.dispatch.vehicles[1].name, /ABC 1234/);
    for (const selection of [{ drivers: [{ id: driver2 }] }, { vehicles: [{ id: vehicle2 }] }]) {
      await assert.rejects(
        save("tasks", null, { ...multi, dispatch: { crew: [], ...selection } }),
        rejected(422),
      );
    }
    await assert.rejects(
      save("resources", driver2, {
        kind: "person",
        name: "Second driver",
        version: 1,
        active: true,
        details: { driver: false },
      }),
      rejected(422),
    );
    await save("tasks", assigned.id, {
      version: assigned.version,
      dispatch: { crew: [], drivers: [{ id: driver }], vehicles: [] },
    });
    assert.equal((await day("2099-02-01")).bookings.length, 1);
    const weekly = await save("tasks", null, {
      title: "Weekly",
      allDayDate: "2027-03-01",
      repeat: { frequency: "weekly", count: 2 },
    });
    assert.equal(weekly.occurrences[0].all_day_date, "2027-03-08");
  } finally {
    await db.close();
  }
});
