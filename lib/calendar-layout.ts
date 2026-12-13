import type { Task } from "./preview-tasks";

export type CalendarSegment = {
  task: Task;
  dates: string[];
  start: number;
  length: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
  spanning: boolean;
};

/** Pack one visible week into non-overlapping event rows, with ranges first. */
export function calendarWeekLayout(tasks: Task[], dates: string[], onDate: (task: Task, date: string) => boolean): CalendarSegment[] {
  if (!dates.length) return [];
  const adjacent = (date: string, offset: number) => {
    const next = new Date(date + "T12:00:00Z");
    next.setUTCDate(next.getUTCDate() + offset);
    return next.toISOString().slice(0, 10);
  };
  const segments = tasks.flatMap(task => {
    const covered = dates.filter(date => onDate(task, date));
    if (!covered.length) return [];
    const continuesBefore = onDate(task, adjacent(dates[0], -1));
    const continuesAfter = onDate(task, adjacent(dates[dates.length - 1], 1));
    return [{ task, dates: covered, start: dates.indexOf(covered[0]), length: covered.length, lane: 0, continuesBefore, continuesAfter, spanning: covered.length > 1 || continuesBefore || continuesAfter }];
  }).sort((a, b) => Number(b.spanning) - Number(a.spanning) || a.start - b.start || b.length - a.length || a.task.time.localeCompare(b.task.time) || a.task.title.localeCompare(b.task.title) || a.task.id.localeCompare(b.task.id));
  const occupied: boolean[][] = [];
  for (const segment of segments) {
    let lane = occupied.findIndex(row => segment.dates.every((_, index) => !row[segment.start + index]));
    if (lane < 0) { lane = occupied.length; occupied.push(Array(dates.length).fill(false)); }
    segment.lane = lane;
    for (let day = segment.start; day < segment.start + segment.length; day++) occupied[lane][day] = true;
  }
  return segments;
}
