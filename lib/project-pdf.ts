import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { pdfFonts } from "./daily-pdf";
import type { Project, Member } from "./workspace-directory";
import type { Task } from "./preview-tasks";
import { groupTasksByPhase, projectWbsNumbers, sortProjectTasks, projectProgress, taskOverdueDays, taskDurationDays, ganttRange, ganttDay, ganttDate, projectGanttRange } from "./workspace-client";

const BLUE = [23, 78, 124] as const;
const STATUS_COLORS: Record<Task["status"], [number, number, number]> = {
  "To do": [93, 116, 143], "In progress": [37, 116, 190], Done: [40, 128, 82], "On Hold": [180, 119, 32],
};
const dateLabel = (date?: string) => date ? new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00Z`)) : "Not set";

export async function buildProjectPdf(company: string, project: Project, tasks: Task[], members: Member[], today: string, timezone: string, embeddedFonts?: { normal: string; bold: string }) {
  const font = embeddedFonts || await pdfFonts();
  const doc = new jsPDF({ orientation: "landscape", format: "a4", unit: "pt" });
  doc.addFileToVFS("NotoSans-Regular.ttf", font.normal); doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", font.bold); doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold"); doc.setFont("NotoSans");
  doc.setProperties({ title: `Project report - ${project.name}`, subject: "Project summary, task schedule and Gantt chart", author: company });
  const names = new Map(members.map(member => [member.id, member.name]));
  const progress = projectProgress(tasks, today), numbers = projectWbsNumbers(tasks);
  const sorted = groupTasksByPhase(sortProjectTasks(tasks, numbers));
  const width = doc.internal.pageSize.getWidth(), height = doc.internal.pageSize.getHeight(), margin = 32;
  const sections = new Map<number, string>();
  const tableStyles = { font: "NotoSans", fontSize: 8, cellPadding: 7, overflow: "linebreak" as const, lineColor: [216, 224, 232] as [number, number, number], lineWidth: 0.35, textColor: [40, 52, 66] as [number, number, number] };
  const headStyles = { fillColor: [...BLUE] as [number, number, number], textColor: 255, fontStyle: "bold" as const };
  const margins = { left: margin, right: margin, top: 110, bottom: 44 };
  const markSection = (section: string) => { sections.set(doc.getCurrentPageInfo().pageNumber, section); };
  const lastY = () => (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  const fit = (text: string, available: number) => {
    let value = text.replace(/\s+/g, " ").trim();
    if (doc.getTextWidth(value) <= available) return value;
    while (value && doc.getTextWidth(`${value}…`) > available) value = value.slice(0, -1);
    return `${value}…`;
  };
  autoTable(doc, {
    startY: 110, head: [["PROJECT INFORMATION", ""]],
    body: [
      ["Project", project.name], ["Status", project.status || "Planning"],
      ["Client", project.clientName || "Not set"], ["Project manager", names.get(project.managerId || "") || "Unassigned"],
      ["Site address", project.siteAddress || "Not set"],
      ["Project start / target", `${dateLabel(project.startDate)} / ${dateLabel(project.targetDate)}`],
      ["Report date", `${dateLabel(today)} (${timezone})`],
    ],
    styles: tableStyles, headStyles, columnStyles: { 0: { cellWidth: 150, fontStyle: "bold" } },
    margin: margins, didDrawPage: () => markSection("Project summary"),
  });
  autoTable(doc, {
    startY: lastY() + 18, head: [["Task completion", "In progress", "To do / On hold", "Overdue", "Checklist completion"]],
    body: [[`${progress.done} / ${progress.total} (${progress.percent}%)`, String(tasks.filter(task => task.status === "In progress").length), `${tasks.filter(task => task.status === "To do").length} / ${tasks.filter(task => task.status === "On Hold").length}`, String(progress.overdue), `${progress.checklistDone} / ${progress.checklistTotal}`]],
    styles: tableStyles, headStyles, margin: margins, didDrawPage: () => markSection("Project summary"),
  });
  if (project.description.trim()) autoTable(doc, {
    startY: lastY() + 18, head: [["PROJECT DESCRIPTION"]], body: [[project.description]],
    styles: tableStyles, headStyles, margin: margins, didDrawPage: () => markSection("Project summary"),
  });
  doc.addPage();
  const detailRows = sorted.flatMap(task => {
    const duration = taskDurationDays(task), overdue = taskOverdueDays(task, today);
    const main = [numbers[task.id], task.title + (task.phase ? `\nPhase: ${task.phase}` : ""), names.get(task.assignee) || "Unassigned", task.status,
      `${task.date ? dateLabel(task.date) : "Unscheduled"}${task.time ? ` ${task.time}` : ""}`,
      `${dateLabel(task.endDate || task.dueDate)}${task.endTime ? ` ${task.endTime}` : ""}`, duration === null ? "-" : `${duration}d`, overdue ? `${overdue}d` : "-"];
    return [main, ...(task.subtasks || []).map((item, index) => [`${numbers[task.id]}.${index + 1}`, item.title, "", item.done ? "Done" : "To do", "", "", "", ""])];
  });
  autoTable(doc, {
    startY: 110, head: [["WBS", "Task / Checklist", "Assigned to", "Status", "Start", "End", "Days", "Aging"]],
    body: detailRows.length ? detailRows : [["-", "No tasks yet", "-", "-", "-", "-", "-", "-"]],
    styles: tableStyles, headStyles, columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: 202 }, 2: { cellWidth: 98 }, 3: { cellWidth: 76 }, 4: { cellWidth: 104 }, 5: { cellWidth: 104 }, 6: { cellWidth: 48 } },
    margin: margins, showHead: "everyPage", rowPageBreak: "avoid", didDrawPage: () => markSection("Task schedule · Days = calendar duration; aging = days overdue"),
  });
  doc.addPage();
  const range = projectGanttRange(tasks, today), todayDay = ganttDay(today)!;
  const chartWidth = width - margin * 2 - 244;
  // Adaptive ticks fit the complete project on each row page without clipping work.
  const ticks: number[] = [];
  if (range.days <= 70) {
    const step = range.days <= 14 ? 2 : 7;
    for (let day = range.start; day <= range.end; day += step) ticks.push(day);
  } else {
    const months = range.days <= 370 ? 1 : range.days <= 1100 ? 3 : range.days <= 2200 ? 6 : Math.ceil(range.days / 365 / 8) * 12;
    const cursor = new Date(`${ganttDate(range.start)}T00:00:00Z`);
    const firstMonth = Math.ceil((cursor.getUTCFullYear() * 12 + cursor.getUTCMonth() + (cursor.getUTCDate() > 1 ? 1 : 0)) / months) * months;
    cursor.setUTCFullYear(Math.floor(firstMonth / 12), firstMonth % 12, 1);
    while (ganttDay(cursor.toISOString().slice(0, 10))! <= range.end) {
      const day = ganttDay(cursor.toISOString().slice(0, 10))!;
      if (day >= range.start) ticks.push(day);
      cursor.setUTCMonth(cursor.getUTCMonth() + months);
    }
  }
  const tickFormat = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", ...(range.days <= 70 ? { month: "short", day: "numeric" } as const : { month: "short", year: "numeric" } as const) });
  autoTable(doc, {
    startY: 110, head: [["WBS / TASK", "STATUS", ""]],
    body: sorted.length ? sorted.map(task => [`${numbers[task.id]}  ${task.title}${task.phase ? `\n${task.phase}` : ""}`, task.status, ""]) : [["No tasks yet", "-", ""]],
    styles: { ...tableStyles, minCellHeight: 38, valign: "middle" }, headStyles: { ...headStyles, minCellHeight: 46 },
    columnStyles: { 0: { cellWidth: 166 }, 1: { cellWidth: 78 }, 2: { cellWidth: chartWidth } },
    margin: margins, showHead: "everyPage", rowPageBreak: "avoid",
    didDrawPage: () => markSection(`Gantt chart · ${dateLabel(ganttDate(range.start))} – ${dateLabel(ganttDate(range.end))}`),
    didDrawCell: data => {
      if (data.column.index !== 2) return;
      const { x, y, width: cellWidth, height: cellHeight } = data.cell;
      const plotX = x + 6, plotWidth = cellWidth - 12;
      const position = (day: number) => plotX + (day - range.start) / range.days * plotWidth;
      doc.setFont("NotoSans", "normal"); doc.setFontSize(7);
      if (data.section === "head") {
        doc.setTextColor(255);
        for (const day of ticks) {
          const tickX = position(day), text = tickFormat.format(new Date(`${ganttDate(day)}T00:00:00Z`));
          if (tickX + doc.getTextWidth(text) < x + cellWidth - 4) doc.text(text, tickX, y + 18);
        }
        doc.setFontSize(6.5); doc.text("Bars: task schedule  |  Red line: report date  |  *: one date missing", plotX, y + 35);
        return;
      }
      doc.setDrawColor(222, 228, 235); doc.setLineWidth(0.4);
      for (const day of ticks) doc.line(position(day), y, position(day), y + cellHeight);
      const task = sorted[data.row.index], span = task ? ganttRange(task) : null;
      if (span) {
        const left = position(span.start), barWidth = Math.max(1, position(span.end + 1) - left);
        doc.setFillColor(...STATUS_COLORS[task.status]);
        doc.roundedRect(left, y + cellHeight / 2 - 6, barWidth, 12, Math.min(2, barWidth / 2), 2, "F");
        if (span.startOnly || span.endOnly) { doc.setTextColor(60); doc.text("*", Math.min(left + barWidth + 2, x + cellWidth - 6), y + cellHeight / 2 + 3); }
      } else { doc.setTextColor(100); doc.text(task ? "Unscheduled" : "No scheduled tasks", plotX + 4, y + cellHeight / 2 + 3); }
      if (todayDay >= range.start && todayDay <= range.end) {
        doc.setDrawColor(190, 48, 55); doc.setLineWidth(0.8); doc.line(position(todayDay), y, position(todayDay), y + cellHeight);
      }
    },
  });
  const generated = new Intl.DateTimeFormat("en-PH", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(new Date());
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFillColor(...BLUE); doc.rect(margin, 24, width - margin * 2, 4, "F");
    doc.setFont("NotoSans", "bold"); doc.setFontSize(10); doc.setTextColor(...BLUE);
    doc.text(fit(company, width - margin * 2 - 180), margin, 46);
    doc.setFontSize(9); doc.text("PROJECT REPORT", width - margin, 46, { align: "right" });
    doc.setFontSize(17); doc.setTextColor(30, 44, 59); doc.text(fit(project.name, width - margin * 2), margin, 71);
    doc.setFont("NotoSans", "normal"); doc.setFontSize(8); doc.setTextColor(85);
    doc.text(sections.get(page) || "Project report", margin, 94);
    doc.setDrawColor(210, 220, 230); doc.setLineWidth(0.5); doc.line(margin, height - 35, width - margin, height - 35);
    doc.setFontSize(7); doc.text(`Generated ${generated} | ${timezone} | Full project`, margin, height - 22);
    doc.text(`Page ${page} of ${pages}`, width - margin, height - 22, { align: "right" });
  }
  return doc;
}
