import type { Member } from "./workspace-directory";

export function birthdaysOnDate(members: Member[], date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date) return [];
  return members.filter(member => member.active && member.birthdayMonth === Number(date.slice(5,7)) && member.birthdayDay === Number(date.slice(8,10)));
}
