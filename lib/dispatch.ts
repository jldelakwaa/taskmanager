import { zonedInstant } from "./workspace-client";

export type Site = { site: string; contact: string; phone: string };
export const emptySite: Site = { site: "", contact: "", phone: "" };
export type Resource = {
  id: string;
  kind: "person" | "vehicle" | "client";
  name: string;
  active: boolean;
  version: number;
  details: {
    notes: string;
    position?: string;
    skills?: string;
    member?: string;
    driver?: boolean;
    plate?: string;
    type?: string;
    email?: string;
    sites?: Site[];
  };
};
export type Dispatch = Site & {
  clientId: string;
  client: string;
  crew: { id: string; role: string; name?: string }[];
  driverId: string;
  driver?: string;
  vehicleId: string;
  vehicle?: string;
  departure: string;
  arrival: string;
  completion: string;
};
export type Repeat = { frequency: "daily" | "weekly" | "monthly"; count: number };
export type Booking = {
  id: string;
  resource_id: string;
  task_id: string | null;
  starts_at: string;
  ends_at: string;
  reason: string;
  title: string | null;
};
export type Job = {
  id: string;
  title: string;
  scheduled_start: string;
  scheduled_end: string;
  dispatch: Dispatch;
  project?: string;
  assignee?: string;
};
export type Schedule = { resources: Resource[]; bookings: Booking[]; jobs: Job[] };
export function busyResources(
  bookings: Booking[],
  date: string,
  start: string,
  end: string,
  zone: string,
  taskId?: string,
) {
  if (!date || !start || !end || start >= end) return null;
  try {
    const from = Date.parse(zonedInstant(date, start, zone)),
      to = Date.parse(zonedInstant(date, end, zone));
    return new Set(
      bookings
        .filter((b) => b.task_id !== taskId && Date.parse(b.starts_at) < to && Date.parse(b.ends_at) > from)
        .map((b) => b.resource_id),
    );
  } catch {
    return null;
  }
}
export function localTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}
export function mapUrl(site: string) {
  return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(site);
}
export function dispatchText(d: Dispatch) {
  return [
    ["Client", d.client],
    ["Address", d.site],
    ["Contact", [d.contact, d.phone].filter(Boolean).join(" · ")],
    ["Departure", d.departure],
    ["Expected arrival", d.arrival],
    ["Expected completion", d.completion],
    ["Manpower", d.crew.map((w) => [w.name, w.role].filter(Boolean).join(" - ")).join(", ")],
    ["Driver", d.driver],
    ["Vehicle", d.vehicle],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => k + ": " + v)
    .join("\n");
}
