import {plainTextDocument,validateRichDocument,type RichNode} from './task-rich-text.mjs';
import type {Task} from './preview-tasks';
export type TaskDraft={base:Task|null;task:Task;updatedAt:number};
const EVENT='coliconstruct-task-drafts';
export const taskDraftKey=(scope:string)=>'coliconstruct-task-drafts-v1:'+encodeURIComponent(scope);
function isDraftTask(value:unknown):value is Task {
 if(!value||typeof value!=="object")return false;const row=value as Task;
 return [row.id,row.title,row.description,row.assignee,row.project,row.date,row.time].every(item=>typeof item==='string')&&['To do','In progress','Done','On Hold'].includes(row.status)&&['Low','Medium','High'].includes(row.priority)&&(row.subtasks===undefined||Array.isArray(row.subtasks)&&row.subtasks.every(item=>!!item&&typeof item.id==='string'&&typeof item.title==='string'&&typeof item.done==='boolean'));
}
/** Compare editable values rather than transport defaults, versions or derived timestamps. */
export function taskDraftContent(task:Task):string {
 function documentNode(node:RichNode):unknown {
  return {type:node.type,...(node.text!==undefined?{text:node.text}:{}),...(node.marks?.length?{marks:[...node.marks].sort((a,b)=>a.type.localeCompare(b.type))}:{}),...(node.type==='orderedList'?{start:node.attrs?.start || 1}:{}),...(node.content?.length?{content:node.content.map(documentNode)}:{})};
 }
 let doc:unknown;try{doc=documentNode(validateRichDocument(task.descriptionDoc || plainTextDocument(task.description.trim())));}catch{doc=task.descriptionDoc;}
 return JSON.stringify({dispatch:task.dispatch ?? null,repeat:task.repeat,title:task.title.trim(),description:task.description.trim(),doc,color:task.color || 'blue',status:task.status,priority:task.priority,assignee:task.assignee || '',project:task.projectId || (task.project==='No project' ? '' : task.project || ''),date:task.date || '',time:task.time || '',endDate:task.endDate || task.dueDate || '',endTime:task.endTime || '',dueDate:task.dueDate || '',phase:task.phase || '',wbs:task.wbs || '',subtasks:task.subtasks || []});
}
export function hasTaskDraftChanges(base:Task|null,task:Task){return !base || taskDraftContent(base)!==taskDraftContent(task);}
export function parseTaskDrafts(raw:string|null):TaskDraft[]{try{const rows:unknown=JSON.parse(raw||'[]');return Array.isArray(rows) ? rows.filter((row):row is TaskDraft=>!!row&&typeof row==='object'&&typeof row.updatedAt==='number'&&isDraftTask(row.task)&&(row.base===null||isDraftTask(row.base)&&row.base.id===row.task.id)&&hasTaskDraftChanges(row.base,row.task)) : [];}catch{return [];}}

export function readTaskDrafts(scope:string){try{return scope ? localStorage.getItem(taskDraftKey(scope))||'[]' : '[]';}catch{return '[]';}}
export function subscribeTaskDrafts(listener:()=>void){window.addEventListener(EVENT,listener);window.addEventListener('storage',listener);return ()=>{window.removeEventListener(EVENT,listener);window.removeEventListener('storage',listener);};}
export function storeTaskDraft(scope:string,base:Task|null,task:Task){if(!scope)return true;if(!hasTaskDraftChanges(base,task))return true;try{const rows=parseTaskDrafts(readTaskDrafts(scope)),old=rows.find(row=>row.task.id===task.id);if(old&&JSON.stringify(old.task)===JSON.stringify(task))return true;localStorage.setItem(taskDraftKey(scope),JSON.stringify([...rows.filter(row=>row.task.id!==task.id),{base,task,updatedAt:Date.now()}]));window.dispatchEvent(new Event(EVENT));return true;}catch{return false;}}
export function discardTaskDraft(scope:string,id:string){try{const key=taskDraftKey(scope),rows=parseTaskDrafts(readTaskDrafts(scope)).filter(row=>row.task.id!==id);if(rows.length)localStorage.setItem(key,JSON.stringify(rows));else localStorage.removeItem(key);window.dispatchEvent(new Event(EVENT));}catch{}}
