import {checklistStatus} from "./task-checklist-status.mjs";
import type {Task,Status} from './preview-tasks';
export type ProgressChange={status:Status}|{subtaskId:string;done:boolean};
type Field<T>={value:T;sequence:number};
type Entry={id:string;scope:string;status?:Field<Status>;checks:Map<string,Field<boolean>>;running:boolean;ready:boolean;failed:boolean;reloading:boolean;message:string;retryable?:boolean;waiting?:boolean;baseStatus?:Status;updatedAt?:number;timer?:ReturnType<typeof setTimeout>};
export type ProgressView={id:string;scope:string;status?:Status;checks:Record<string,boolean>;pending:boolean;failed:boolean;message:string;waiting?:boolean};
export type SavedProgress={id:string;status?:Status;checks:Record<string,boolean>;baseStatus?:Status;updatedAt:number;retryable:boolean};
type Dependencies={scope:()=>string;task:(id:string)=>Task|undefined;write:(id:string,body:{version:number|undefined;status?:Status;subtasks?:Task['subtasks']})=>Promise<number|void>;reload:(id:string)=>Promise<void>;change:()=>void;online?:()=>boolean;fatal?:(id:string,error:unknown)=>void};
/** Checkbox intents are merged by field and serialized per task, with bounded parallelism. */
export class TaskProgressQueue {
 private jobs=new Map<string,Promise<boolean>>();private holds=new Set<string>();private waiters=new Set<()=>void>();private epoch=0;
 private versions=new Map<string,Map<number|undefined,number|undefined>>();
 recordVersion(id:string,from:number|undefined,to:number|undefined){if(from===to)return;let links=this.versions.get(id);if(!links){links=new Map();this.versions.set(id,links);}links.set(from,to);}
 canRebase(id:string,from:number|undefined,to:number|undefined){const seen=new Set<number|undefined>();while(from!==to){if(seen.has(from)||!this.versions.get(id)?.has(from))return false;seen.add(from);from=this.versions.get(id)!.get(from);}return true;}
 private settled(id:string,scope:string,epoch:number):Promise<boolean>{return new Promise(resolve=>{const check=()=>{if(this.disposed||epoch!==this.epoch||this.deps.scope()!==scope){this.waiters.delete(check);resolve(false);return;}const entry=this.entries.get(id);if(entry?.failed&&!entry.reloading){this.waiters.delete(check);resolve(false);}else if(!entry){this.waiters.delete(check);resolve(true);}};this.waiters.add(check);check();});}
 runAfterProgress(id:string,action:()=>Promise<boolean>):Promise<boolean>{
  const scope=this.deps.scope(),epoch=this.epoch,previous=this.jobs.get(id);
  const job=(async()=>{if(previous)await previous.catch(()=>false);if(!await this.settled(id,scope,epoch))return false;this.holds.add(id);try{return await action();}finally{if(epoch===this.epoch){this.holds.delete(id);this.pump();}}})();
  this.jobs.set(id,job);void job.finally(()=>{if(this.jobs.get(id)===job)this.jobs.delete(id);}).catch(()=>{});return job;
 }
 private entries=new Map<string,Entry>();private sequence=0;private active=0;private disposed=false;private listeners=new Set<()=>void>();private view:ProgressView[]=[];
 subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};};
 getSnapshot=()=>this.view;
 activate(){this.disposed=false;}
 private publish(){for(const check of this.waiters)check();this.view=[...this.entries.values()].map(e=>({id:e.id,scope:e.scope,status:e.status?.value,checks:Object.fromEntries([...e.checks].map(([id,field])=>[id,field.value])),waiting:e.waiting,pending:!e.failed||e.reloading,failed:e.failed,message:e.message}));this.deps.change();for(const listener of this.listeners)listener();}
 private deps:Dependencies;private delay:number;private concurrency:number;
 constructor(deps:Dependencies={scope:()=>"",task:()=>undefined,write:async()=>{},reload:async()=>{},change:()=>{}},delay=100,concurrency=3){this.deps=deps;this.delay=delay;this.concurrency=concurrency;}
 configure(deps:Dependencies){this.deps=deps;}
 enqueue(id:string,intent:ProgressChange) {
  const task=this.deps.task(id);if(this.disposed||!task)return;
  let entry=this.entries.get(id);
  if(!entry||entry.scope!==this.deps.scope()){entry={id,scope:this.deps.scope(),checks:new Map(),running:false,ready:false,failed:false,reloading:false,message:''};this.entries.set(id,entry);}
  if(entry.failed){entry.status=undefined;entry.checks.clear();entry.baseStatus=task.status;}
  entry.updatedAt=Date.now();entry.baseStatus??=task.status;entry.retryable=true;entry.waiting=this.deps.online?.()===false;
  if('status' in intent)entry.status={value:intent.status,sequence:++this.sequence};
  else {if(!task.subtasks?.some(item=>item.id===intent.subtaskId))return;entry.checks.set(intent.subtaskId,{value:intent.done,sequence:++this.sequence});}
  entry.failed=false;entry.message='';
  if(entry.timer)clearTimeout(entry.timer);
  if(!entry.running){entry.ready=false;entry.timer=setTimeout(()=>{entry!.ready=true;entry!.timer=undefined;this.pump();},this.delay);}
  this.publish();
 }
 optimistic(task:Task){const e=this.entries.get(task.id);if(!e||e.scope!==this.deps.scope()||e.failed)return task;return applyProgressView(task,{id:e.id,scope:e.scope,status:e.status?.value,checks:Object.fromEntries([...e.checks].map(([id,field])=>[id,field.value])),pending:true,failed:false,message:''});}
 pending(id:string){const e=this.entries.get(id);return !!e&&e.scope===this.deps.scope()&&(!e.failed||e.reloading);}
 hasPending(){return [...this.entries.keys()].some(id=>this.pending(id));}
 hasUnsaved(){return this.jobs.size>0 || [...this.entries.values()].some(e=>e.scope===this.deps.scope());}
 errors(){return [...this.entries.values()].filter(e=>e.scope===this.deps.scope()&&e.failed&&!e.reloading).map(e=>({id:e.id,title:this.deps.task(e.id)?.title||'Task',message:e.message}));}
 discard(id:string){const e=this.entries.get(id);if(!e||e.running||e.reloading)return;if(e.timer)clearTimeout(e.timer);this.entries.delete(id);this.publish();}
 async retry(id:string,automatic=false){const e=this.entries.get(id);if(!e||(!e.failed&&!e.waiting)||e.reloading)return;e.reloading=true;this.publish();try{await this.deps.reload(id);if(!this.valid(e))return;const current=this.deps.task(id);if(automatic&&e.status&&e.baseStatus&&current&&current.status!==e.baseStatus&&current.status!==e.status.value){const conflict=new Error('Task status changed elsewhere. Review it before retrying.');Object.assign(conflict,{status:409});throw conflict;}if(!automatic&&current)e.baseStatus=current.status;e.failed=false;e.waiting=false;e.message='';e.ready=true;}catch(error){if(this.valid(e))this.fail(e,error);}finally{e.reloading=false;if(this.valid(e)){this.publish();this.pump();}}}
 exportPending():SavedProgress[]{return [...this.entries.values()].filter(e=>e.scope===this.deps.scope()).map(e=>({id:e.id,status:e.status?.value,checks:Object.fromEntries([...e.checks].map(([id,field])=>[id,field.value])),baseStatus:e.baseStatus,updatedAt:e.updatedAt || Date.now(),retryable:e.retryable!==false}));}
 restore(records:SavedProgress[]){for(const row of records){if(this.entries.has(row.id))continue;this.entries.set(row.id,{id:row.id,scope:this.deps.scope(),checks:new Map(Object.entries(row.checks).map(([id,value])=>[id,{value,sequence:++this.sequence}])),status:row.status ? {value:row.status,sequence:++this.sequence} : undefined,baseStatus:row.baseStatus,updatedAt:row.updatedAt,retryable:row.retryable,running:false,ready:false,failed:!row.retryable,waiting:row.retryable,reloading:false,message:row.retryable ? '' : 'Unsaved changes recovered. Review and retry.'});}this.publish();}
 connectionChanged(online:boolean){if(!online){for(const e of this.entries.values())if(!e.running&&!e.failed){e.waiting=true;e.ready=false;}this.publish();return;}this.resume();}
 private resuming=false;
 resume(){
  if(this.resuming||this.disposed||this.deps.online?.()===false)return;
  const ids=[...this.entries.values()].filter(e=>(e.failed||e.waiting)&&e.retryable&&!e.running&&!e.reloading).map(e=>e.id),epoch=this.epoch;
  if(!ids.length)return;this.resuming=true;
  const worker=async()=>{while(ids.length&&!this.disposed&&epoch===this.epoch&&this.deps.online?.()!==false){const id=ids.shift()!;await this.retry(id,true);}};
  void Promise.all(Array.from({length:this.concurrency},worker)).finally(()=>{if(epoch===this.epoch)this.resuming=false;});
 }
 reset(){this.epoch++;this.resuming=false;this.versions.clear();this.jobs.clear();this.holds.clear();for(const e of this.entries.values())if(e.timer)clearTimeout(e.timer);this.entries.clear();this.publish();}
 dispose(){this.resuming=false;this.disposed=true;this.epoch++;for(const check of this.waiters)check();this.jobs.clear();this.holds.clear();this.versions.clear();for(const e of this.entries.values())if(e.timer)clearTimeout(e.timer);this.entries.clear();this.view=[];this.listeners.clear();}
 private valid(e:Entry){return !this.disposed&&this.entries.get(e.id)===e&&e.scope===this.deps.scope();}
 private fail(e:Entry,error:unknown){const status=typeof error==='object'&&error&&'status' in error ? Number(error.status) : 0;e.retryable=status===0||status===408||status===429||status>=500;e.waiting=e.retryable&&this.deps.online?.()===false;e.failed=!e.waiting;e.ready=false;e.message=error instanceof Error?error.message:'Could not save checkbox changes.';this.deps.fatal?.(e.id,error);}
 private pump(){if(this.disposed)return;for(const e of this.entries.values()){if(this.active>=this.concurrency)break;if(!this.valid(e)||this.holds.has(e.id)||e.running||e.failed||e.waiting||e.reloading||!e.ready)continue;void this.flush(e);}}
 private async flush(e:Entry){e.running=true;e.ready=false;this.active++;this.publish();try{
  while(this.valid(e)){
   const base=this.deps.task(e.id);if(!base)throw new Error('This task is no longer available.');
   const status=e.status,checks=new Map(e.checks);
   if(!status&&!checks.size)break;
   if([...checks.keys()].some(id=>!base.subtasks?.some(item=>item.id===id)))throw Object.assign(new Error('A subtask was changed or removed. Discard these changes and reopen the task.'),{status:409});
   const desired=this.optimistic(base),body:{version:number|undefined;status?:Status;subtasks?:Task['subtasks']}={version:base.version};
   if((status||checks.size)&&desired.status!==base.status)body.status=desired.status;
   if(checks.size&&JSON.stringify(desired.subtasks)!==JSON.stringify(base.subtasks))body.subtasks=desired.subtasks;
   if(body.status!==undefined||body.subtasks!==undefined){const version=await this.deps.write(e.id,body);if(this.valid(e))this.recordVersion(e.id,base.version,typeof version === "number" ? version : this.deps.task(e.id)?.version);}
   if(!this.valid(e))return;
   if(status?.sequence===e.status?.sequence)e.status=undefined;
   for(const [id,value] of checks)if(e.checks.get(id)?.sequence===value.sequence)e.checks.delete(id);
   if(!e.status&&!e.checks.size){this.entries.delete(e.id);break;}
  }
 }catch(error){if(this.valid(e))this.fail(e,error);}finally{e.running=false;this.active--;if(!this.disposed){this.publish();this.pump();}}}
}

export function applyProgressView(task:Task,view?:ProgressView) {
 if(!view||view.failed)return task;
 const next={...task,...(view.status?{status:view.status}:{}),...(Object.keys(view.checks).length?{subtasks:task.subtasks?.map(item=>Object.hasOwn(view.checks,item.id)?{...item,done:view.checks[item.id]}:item)}:{})};
 return {...next,status:checklistStatus(next.status,next.subtasks)};
}
