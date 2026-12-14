export const PERIOD_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function parsePeriod(text: string, unit: "month" | "date") {
  let canonical = text.trim();
  const words = canonical.match(unit === "month" ? /^([a-z]+)\s+(\d{4})$/i : /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
  if (words) {
    const month = PERIOD_MONTHS.findIndex(value => value.toLowerCase() === words[1].toLowerCase());
    if (month < 0) return null;
    canonical = unit === "month" ? `${words[2]}-${String(month + 1).padStart(2, "0")}` : `${words[3]}-${String(month + 1).padStart(2, "0")}-${words[2].padStart(2, "0")}`;
  }
  if (!(unit === "month" ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/).test(canonical)) return null;
  const day = unit === "month" ? canonical + "-01" : canonical;
  const date = new Date(day + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? canonical : null;
}
export function formatPeriod(value: string, unit: "month" | "date") {
  const valid = parsePeriod(unit === "month" ? value.slice(0, 7) : value, unit);
  if (!valid) return value;
  const [year, month, day] = valid.split("-");
  return unit === "month" ? `${PERIOD_MONTHS[Number(month) - 1]} ${year}` : `${PERIOD_MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`;
}
