import type {Task} from "./preview-tasks";
import {checklistStatus} from "./task-checklist-status.mjs";
/** Reapply only fields edited by this form, preserving locally committed progress. */
export function rebaseTaskEdit(base:Task,desired:Task,latest:Task):Task {
 const next={...latest};
 const fields=["title","description","descriptionDoc","color","status","priority","assignee","projectId","project","date","time","endDate","endTime","dueDate","phase","wbs","dispatch"] as const;
 for(const field of fields)if(JSON.stringify(base[field])!==JSON.stringify(desired[field]))Object.assign(next,{[field]:desired[field]});
 const structure=(task:Task)=>JSON.stringify(task.subtasks?.map(({id,title})=>({id,title})) || []);
 if(structure(base)!==structure(desired))next.subtasks=desired.subtasks?.map(item=>{
  const before=base.subtasks?.find(old=>old.id===item.id),current=latest.subtasks?.find(old=>old.id===item.id);
  return before&&current&&before.done===item.done ? {...item,done:current.done} : item;
 });
 else next.subtasks=latest.subtasks?.map(item=>{const before=base.subtasks?.find(old=>old.id===item.id),after=desired.subtasks?.find(old=>old.id===item.id);return before&&after&&before.done!==after.done ? {...item,done:after.done} : item;});
 next.status=checklistStatus(next.status,next.subtasks);return next;
}
