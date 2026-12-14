const STATUSES:readonly unknown[]=['To do','In progress','Done','On Hold'];
import type {SavedProgress} from './task-progress-queue';

const PREFIX='coliconstruct-progress-v1:';
export function parseSavedProgress(raw:string|null):SavedProgress[]{
 try {
  const rows:unknown=JSON.parse(raw || '[]');if(!Array.isArray(rows))return [];
  return rows.filter((row):row is SavedProgress=>!!row&&typeof row==='object'&&typeof row.id==='string'&&row.id.length<=200&&typeof row.updatedAt==='number'&&typeof row.retryable==='boolean'&&(!row.status||STATUSES.includes(row.status))&&(!row.baseStatus||STATUSES.includes(row.baseStatus))&&(!row.status||STATUSES.includes(row.baseStatus))&&!!row.checks&&typeof row.checks==='object'&&!Array.isArray(row.checks)&&Object.keys(row.checks).length<=50&&Object.values(row.checks).every(value=>typeof value==='boolean'));
 }catch{return [];}
}

/** Each live tab owns a separate journal. Locks prevent replaying another live tab's work. */
export class ProgressRecovery {
 readonly scope:string;private key:string;private prefix:string;private closed=false;private releases=new Set<()=>void>();
 private restore:(rows:SavedProgress[])=>void;private failure:(failed:boolean)=>void;
 constructor(scope:string,restore:(rows:SavedProgress[])=>void,failure:(failed:boolean)=>void){
  this.scope=scope;this.prefix=PREFIX+encodeURIComponent(scope)+':';this.restore=restore;this.failure=failure;
  const sessionKey=this.prefix+'session';let id=typeof crypto.randomUUID==='function' ? crypto.randomUUID() as string : Array.from(crypto.getRandomValues(new Uint32Array(4)),value=>value.toString(16).padStart(8,'0')).join('');
  if(!navigator.locks)try{id=sessionStorage.getItem(sessionKey)||id;sessionStorage.setItem(sessionKey,id);}catch{}
  this.key=this.prefix+id;
 }
 async start(){
  try{
   if(navigator.locks)await this.own(this.key);
   if(this.closed)return;
   const keys=Object.keys(localStorage).filter(key=>key.startsWith(this.prefix)&&!key.endsWith(':session'));
   const recovered=new Map<string,SavedProgress>();
   for(const key of keys){
    const claimed=key===this.key||!navigator.locks&&key===this.key||!!navigator.locks&&await this.own(key);
    if(!claimed||this.closed)continue;
    for(const row of parseSavedProgress(localStorage.getItem(key))){const before=recovered.get(row.id);if(!before||before.updatedAt<row.updatedAt)recovered.set(row.id,row);}
   }
   if(this.closed)return;
   if(recovered.size){this.restore([...recovered.values()]);}
   // Restore synchronously persists the consolidated journal before old journals disappear.
   for(const key of keys)if(key!==this.key&&this.claimed.has(key)&&!this.storageFailed)localStorage.removeItem(key);
  }catch{this.failure(true);}
 }
 private claimed=new Set<string>();private storageFailed=false;
 private own(key:string):Promise<boolean>{
  return new Promise(resolve=>{void navigator.locks.request(key,{ifAvailable:true},async lock=>{
   if(!lock||this.closed){resolve(false);return;}
   this.claimed.add(key);await new Promise<void>(release=>{this.releases.add(release);resolve(true);});
  }).catch(()=>resolve(false));});
 }
 save(rows:SavedProgress[]){
  if(this.closed)return;
  try{if(rows.length)localStorage.setItem(this.key,JSON.stringify(rows));else localStorage.removeItem(this.key);this.storageFailed=false;this.failure(false);}catch{this.storageFailed=true;this.failure(true);}
 }
 close(){this.closed=true;for(const release of this.releases)release();this.releases.clear();}
}
