import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { pdfFonts, type DailyPdfGroup } from "./daily-pdf";
import type { ActivityPage } from "./activity-types";

export type ReportPdfOptions = { company: string; date: string; timezone: string; user: string; project: string; activity?: ActivityPage; groups?: DailyPdfGroup[] };
export async function buildReportPdf(options: ReportPdfOptions, embeddedFonts?: { normal: string; bold: string }) {
  const { company, date, timezone, user, project, activity, groups = [] } = options;
  const font = embeddedFonts || await pdfFonts(), doc = new jsPDF({ orientation: "landscape", format: "a4", unit: "pt" });
  for (const [weight, data] of [["normal", font.normal], ["bold", font.bold]]) { doc.addFileToVFS(`Report-${weight}.ttf`, data); doc.addFont(`Report-${weight}.ttf`, "NotoSans", weight); }
  doc.setFont("NotoSans");
  const title = activity ? "DAILY ACTIVITY REPORT" : "DAILY SCHEDULE REPORT";
  doc.setProperties({ title: `${activity ? "Daily activity" : "Daily schedule"} report - ${date}`, author: company, subject: "Selected date, filters, summary and complete report rows" });
  const width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight();
  const styles = { font: "NotoSans", fontSize: 8, cellPadding: 6, overflow: "linebreak" as const, lineWidth: 0.35, lineColor: [216, 224, 232] as [number, number, number] };
  const headStyles = { fillColor: [23, 78, 124] as [number, number, number], fontStyle: "bold" as const };
  const margin = { top: 110, bottom: 42, left: 32, right: 32 };
  const timestamp = (value: string) => new Intl.DateTimeFormat("en-PH", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
  const reportDate = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", dateStyle: "long" }).format(new Date(`${date}T00:00:00Z`));
  autoTable(doc, { startY: 110, head: [["Report date", activity ? "Changed by" : "Assigned to", "Project"]], body: [[reportDate, user, project]], styles, headStyles, margin });
  let y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  if (activity?.summary) {
    const s = activity.summary;
    autoTable(doc, { startY: y, head: [["Tasks updated", "Completed", "Started", "On hold", "Reopened", "Recorded changes"]], body: [[s.tasks, s.completed, s.started, s.on_hold, s.reopened, s.events]], styles, headStyles, margin });
    y = (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14;
  }
  if (!activity) {
    const tasks=groups.flatMap(group=>group.tasks);
    autoTable(doc,{startY:y,head:[["Tasks scheduled","Completed","In progress","To do","On hold"]],body:[[tasks.length,...["Done","In progress","To do","On Hold"].map(status=>tasks.filter(task=>task.status===status).length)]],styles,headStyles,margin});
    y=(doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY+14;
  }
  if (activity) autoTable(doc, {
    startY: y, head: [["Time", "Task / Project", "Changed by", "Action / Status", "Changes"]],
    body: activity.items.length ? activity.items.map(event => [timestamp(event.at), `${event.title}\n${event.projectName}`, event.actorName, `${event.action}\n${event.status}`, event.changes.map(change => `${change.label}: ${change.before === null ? "Not set" : change.kind === "timestamp" ? timestamp(change.before) : change.before} -> ${change.after === null ? "Not set" : change.kind === "timestamp" ? timestamp(change.after) : change.after}`).join("\n") || "Saved without field changes."]) : [["-", "No recorded activity", "-", "-", "-"]],
    columnStyles: { 0: { cellWidth: 92 }, 1: { cellWidth: 177 }, 2: { cellWidth: 100 }, 3: { cellWidth: 100 } }, styles, headStyles, margin, showHead: "everyPage", rowPageBreak: "avoid",
  });
  else autoTable(doc, {
    startY: y, head: [["Task / Checklist", "Project", "Assigned to", "Status", "Schedule"]],
    body: groups.flatMap(group => group.tasks.map(task => [task.title + (task.subtasks?.length ? "\n" + task.subtasks.map(item => `${item.done ? "[x]" : "[ ]"} ${item.title}`).join("\n") : ""), task.project || "No project", group.name, task.status, `${task.date}${task.time ? ` ${task.time}` : " · All day"}${task.endDate ? ` - ${task.endDate}${task.endTime ? ` ${task.endTime}` : ""}` : ""}`])),
    styles, headStyles, margin, showHead: "everyPage", rowPageBreak: "avoid",
  });
  const generated = timestamp(new Date().toISOString()), pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setFillColor(23, 78, 124); doc.rect(32, 24, width - 64, 4, "F");
    doc.setFont("NotoSans", "bold"); doc.setTextColor(23, 78, 124); doc.setFontSize(11); doc.text(doc.splitTextToSize(company, width - 64)[0], 32, 48);
    doc.setFontSize(16); doc.text(title, 32, 73);
    doc.setFont("NotoSans", "normal"); doc.setFontSize(8); doc.setTextColor(80); doc.text(`${reportDate} | ${timezone}${activity ? " | Recorded history; status counts may overlap" : " | Current task records; not historical activity"}`, 32, 94);
    doc.setDrawColor(216, 224, 232); doc.line(32, height - 34, width - 32, height - 34); doc.setFontSize(7); doc.text(`Generated ${generated} | ${timezone}`, 32, height - 21); doc.text(`Page ${page} of ${pages}`, width - 32, height - 21, { align: "right" });
  }
  return doc;
}
