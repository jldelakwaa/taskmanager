export function snapTimelineMinute(position: number, start = false) {
  return Math.max(0, Math.min(start ? 1425 : 1440, (start ? Math.floor(position / 15) : Math.round(position / 15)) * 15));
}
export function timelineSelection(date: string, anchor: number, current: number) {
  const start = Math.min(anchor, current);
  const end = anchor === current ? Math.min(anchor + 60, 1440) : Math.max(anchor, current);
  const format = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const finish = new Date(date + "T12:00:00Z");
  if (end === 1440) finish.setUTCDate(finish.getUTCDate() + 1);
  return { start, end, date, time: format(start), endTime: format(end % 1440), endDate: finish.toISOString().slice(0, 10), label: `${format(start)}–${format(end)}` };
}
