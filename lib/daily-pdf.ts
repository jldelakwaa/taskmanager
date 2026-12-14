import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import type { Task } from "./preview-tasks";

export type DailyPdfGroup = { name: string; tasks: Task[] };
let fonts: Promise<{ normal: string; bold: string }> | undefined;
export async function pdfFonts() {
  return fonts ??= Promise.all(["Regular", "Bold"].map(async weight => {
    const response = await fetch(`/fonts/noto-sans/NotoSans-${weight}.ttf`);
    if (!response.ok) throw new Error("The PDF font could not be loaded. Try again.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let text = ""; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(text);
  })).then(([normal, bold]) => ({ normal, bold })).catch(error => { fonts = undefined; throw error; });
}

export async function buildDailyPdf(company: string, date: string, timezone: string, groups: DailyPdfGroup[], embeddedFonts?: { normal: string; bold: string }) {
  if (!groups.length) throw new Error("No tasks to export.");
  const font = embeddedFonts || await pdfFonts();
  const doc = new jsPDF({ orientation: "landscape", format: "letter", unit: "pt" });
  doc.addFileToVFS("NotoSans-Regular.ttf", font.normal); doc.addFont("NotoSans-Regular.ttf", "NotoSans", "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", font.bold); doc.addFont("NotoSans-Bold.ttf", "NotoSans", "bold");
  doc.setFont("NotoSans"); doc.setProperties({ title: `Daily tasks · ${date}`, author: company });
  groups.forEach((group, index) => {
    if (index) doc.addPage();
    autoTable(doc, {
      head: [["Task", "Project", "Status", "Priority", "Schedule", "Deadline", "Notes"]],
      body: group.tasks.map(task => [task.title + (task.subtasks?.length ? `\nSubtasks: ${task.subtasks.filter(item => item.done).length}/${task.subtasks.length}\n` + task.subtasks.map(item => `${item.done ? "[x]" : "[ ]"} ${item.title}`).join("\n") : ""), task.project, task.status, task.priority,
        `${task.date || "Unscheduled"}${task.time ? ` ${task.time} – ${task.endDate || task.date} ${task.endTime}` : " · All day"}`, task.dueDate || "—", task.description]),
      margin: { top: 102, bottom: 42, left: 28, right: 28 },
      styles: { font: "NotoSans", fontSize: 8, cellPadding: 5, overflow: "linebreak", lineColor: [210, 220, 230], lineWidth: 0.4 },
      headStyles: { fillColor: [36, 100, 160], textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 125 }, 1: { cellWidth: 90 }, 2: { cellWidth: 65 }, 3: { cellWidth: 45 }, 4: { cellWidth: 105 }, 5: { cellWidth: 70 } },
      rowPageBreak: "auto", showHead: "everyPage",
      didDrawPage: () => {
        doc.setFillColor(232, 240, 248); doc.rect(28, 22, 736, 64, "F");
        doc.setTextColor(23, 59, 91); doc.setFont("NotoSans", "bold"); doc.setFontSize(10); doc.text(doc.splitTextToSize(company, 710), 38, 36);
        doc.setFont("NotoSans", "normal"); doc.setFontSize(9); doc.text(doc.splitTextToSize(`${date} · ${group.name}`, 710), 38, 68);
      },
    });
  });
  const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle: "short", timeStyle: "short", timeZone: timezone }).format(new Date());
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) { doc.setPage(page); doc.setFont("NotoSans", "normal"); doc.setFontSize(8); doc.setTextColor(80); doc.text(`Generated ${timestamp} · ${timezone}`, 28, 590); doc.text(`${page} / ${pages}`, 764, 590, { align: "right" }); }
  return doc;
}
