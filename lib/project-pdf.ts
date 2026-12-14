import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { pdfFonts } from "./daily-pdf";
import type { Project, Member } from "./workspace-directory";
import type { Task } from "./preview-tasks";
import { groupTasksByPhase, projectWbsNumbers,sortProjectTasks,projectProgress, taskOverdueDays,taskDurationDays } from "./workspace-client";

export async function buildProjectPdf(company:string,project:Project,tasks:Task[],members:Member[],today:string,timezone:string,embeddedFonts?:{normal:string;bold:string}) {
  const font=embeddedFonts || await pdfFonts();
  const doc=new jsPDF({orientation:"landscape",format:"a4",unit:"pt"});
  doc.addFileToVFS("NotoSans-Regular.ttf",font.normal);doc.addFont("NotoSans-Regular.ttf","NotoSans","normal");
  doc.addFileToVFS("NotoSans-Bold.ttf",font.bold);doc.addFont("NotoSans-Bold.ttf","NotoSans","bold");doc.setFont("NotoSans");
  doc.setProperties({title:`Project plan - ${project.name}`,author:company});
  const names=new Map(members.map(member=>[member.id,member.name]));
  const progress=projectProgress(tasks,today),pageWidth=doc.internal.pageSize.getWidth(),pageHeight=doc.internal.pageSize.getHeight();
  autoTable(doc,{startY:72,head:[["Project","Status","Manager","Project dates"]],body:[[project.name,project.status || "Planning",names.get(project.managerId || "") || "Unassigned",`${project.startDate || "Not set"} - ${project.targetDate || "Not set"}`],[`Client: ${project.clientName || "Not set"}`,`Site: ${project.siteAddress || "Not set"}`,`Tasks: ${progress.done}/${progress.total} complete`, `Checklist: ${progress.checklistDone}/${progress.checklistTotal} | Overdue: ${progress.overdue}`]],styles:{font:"NotoSans",fontSize:9,cellPadding:6,overflow:"linebreak"},headStyles:{fillColor:[23,78,124]},margin:{left:28,right:28}});
  const metaEnd=(doc as jsPDF & {lastAutoTable:{finalY:number}}).lastAutoTable.finalY;
  const numbers=projectWbsNumbers(tasks);
  const sorted=groupTasksByPhase(sortProjectTasks(tasks,numbers));
  autoTable(doc,{startY:metaEnd+16,head:[["WBS / Phase","Task / Checklist","Start","End","Assigned to","Status","Aging"]],body:sorted.length ? sorted.map(task=>[`${numbers[task.id]}${task.phase ? `\n${task.phase}` : ""}`,task.title+(task.subtasks?.length ? "\n"+task.subtasks.map((item,index)=>`${numbers[task.id]}.${index+1} ${item.done ? "[x]" : "[ ]"} ${item.title}`).join("\n") : ""),`${task.date || "Unscheduled"}${task.time ? ` ${task.time}` : ""}`,`${task.endDate || task.dueDate || "Not set"}${task.endTime ? ` ${task.endTime}` : ""}\nDuration: ${taskDurationDays(task)===null ? "-" : `${taskDurationDays(task)}d`}`,names.get(task.assignee) || "Unassigned",task.status,taskOverdueDays(task,today) ? `${taskOverdueDays(task,today)} days` : "-"]) : [["-","No tasks yet","-","-","-","-","-"]],styles:{font:"NotoSans",fontSize:8,cellPadding:6,overflow:"linebreak",lineColor:[210,220,230],lineWidth:0.4},headStyles:{fillColor:[23,78,124]},columnStyles:{0:{cellWidth:90},1:{cellWidth:220},2:{cellWidth:85},3:{cellWidth:85},4:{cellWidth:105},5:{cellWidth:90}},margin:{left:28,right:28,top:72,bottom:42},showHead:"everyPage",rowPageBreak:"auto"});
  const generated=new Intl.DateTimeFormat("en-PH",{timeZone:timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date());
  const pages=doc.getNumberOfPages();
  for(let page=1;page<=pages;page++) {doc.setPage(page);doc.setFillColor(23,78,124);doc.rect(28,20,pageWidth-56,36,"F");doc.setFont("NotoSans","bold");doc.setFontSize(11);doc.setTextColor(255);doc.text(doc.splitTextToSize(company, pageWidth-90)[0],40,43);doc.setFont("NotoSans","normal");doc.setFontSize(8);doc.setTextColor(80);doc.text(`Generated ${generated} | ${timezone}`,28,pageHeight-22);doc.text(`${page} / ${pages}`,pageWidth-28,pageHeight-22,{align:"right"});}
  return doc;
}
