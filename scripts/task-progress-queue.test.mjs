import {parseSavedProgress} from "../lib/task-progress-recovery.ts";
import {hasTaskDraftChanges,parseTaskDrafts,taskDraftKey} from "../lib/task-drafts.ts";
import {rebaseTaskEdit} from "../lib/task-edit.ts";
import {taskMutation} from "../lib/workspace-client.ts";
import {checklistStatus} from "../lib/task-checklist-status.mjs";
import test from 'node:test';import assert from 'node:assert/strict';
import {TaskProgressQueue,applyProgressView} from '../lib/task-progress-queue.ts';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await sleep(5);}throw Error('Progress queue did not settle');}
const task=id=>({id,title:id,version:1,status:'To do',subtasks:[{id:'one',title:'One',done:false},{id:'two',title:'Two',done:false},{id:'three',title:'Three',done:false}]});
test('rapid checks merge, independent tasks run together, and same-task writes keep the newest intent',async()=>{
 const rows=new Map(['a','b','c','d'].map(id=>[id,id==='a'?task(id):{...task(id),subtasks:[]}])),calls=[],release=[];let active=0,max=0;
 const queue=new TaskProgressQueue({scope:()=> 'scope',task:id=>rows.get(id),change(){},reload:async()=>{},write:async(id,body)=>{active++;max=Math.max(max,active);calls.push({id,body});await new Promise(resolve=>release.push(resolve));const base=rows.get(id);assert.equal(body.version,base.version);rows.set(id,{...base,...body,version:base.version+1});active--; }},1,3);
 try{
 queue.enqueue('a',{subtaskId:'one',done:true});queue.enqueue('a',{subtaskId:'two',done:true});queue.enqueue('b',{status:'Done'});queue.enqueue('c',{status:'Done'});queue.enqueue('d',{status:'Done'});
 assert.deepEqual(queue.optimistic(rows.get('a')).subtasks.map(item=>item.done),[true,true,false]);await until(()=>calls.length===3);assert.equal(max,3);
 queue.enqueue('a',{subtaskId:'three',done:true});queue.enqueue('b',{status:'To do'});assert.equal(queue.optimistic(rows.get('b')).status,'To do');
 for(let i=0;i<10&&queue.hasPending();i++){for(const resolve of release.splice(0))resolve();await sleep(10);}await until(()=>!queue.hasPending());
 assert.deepEqual(rows.get('a').subtasks.map(item=>item.done),[true,true,true]);assert.equal(rows.get('b').status,'To do');assert.equal(rows.get('d').status,'Done');assert.equal(calls.filter(call=>call.id==='a').length,2);assert.ok(max<=3);
 }finally{queue.dispose();}
});
test('failure rolls back its view, allows other tasks, and explicit retry rebases intents on fresh canonical data',async()=>{
 const rows=new Map(['a','b'].map(id=>[id,id==='a'?task(id):{...task(id),subtasks:[]}]));let fail=true,reloaded=0;
 const queue=new TaskProgressQueue({scope:()=> 'scope',task:id=>rows.get(id),change(){},reload:async id=>{reloaded++;rows.set(id,{...rows.get(id),version:7,title:'Renamed elsewhere',subtasks:rows.get(id).subtasks.map(item=>({...item,done:item.id==='two'}))});},write:async(id,body)=>{if(id==='a'&&fail)throw Error('Offline');const base=rows.get(id);assert.equal(body.version,base.version);rows.set(id,{...base,...body,version:base.version+1});}},1);
 try{queue.enqueue('a',{subtaskId:'one',done:true});queue.enqueue('b',{status:'Done'});await until(()=>!queue.hasPending());assert.equal(queue.optimistic(rows.get('a')).subtasks[0].done,false);assert.equal(rows.get('b').status,'Done');assert.equal(queue.errors().length,1);assert.equal(applyProgressView(rows.get('a'),queue.getSnapshot()[0]).subtasks[0].done,false);
 fail=false;await queue.retry('a');await until(()=>!queue.hasPending());assert.equal(reloaded,1);assert.equal(rows.get('a').title,'Renamed elsewhere');assert.deepEqual(rows.get('a').subtasks.map(item=>item.done),[true,true,false]);assert.equal(queue.errors().length,0);
 }finally{queue.dispose();}
});
test('uncertain responses reconcile through a read without duplicate writes; reverted bursts do not write',async()=>{
 let canonical={...task('a'),subtasks:[]},server={...canonical},calls=0;
 const queue=new TaskProgressQueue({scope:()=> 'scope',task:()=>canonical,change(){},reload:async()=>{canonical=server;},write:async(_id,body)=>{calls++;server={...server,...body,version:server.version+1};throw Error('Response lost');}},10);
 try{queue.enqueue('a',{status:'Done'});queue.enqueue('a',{status:'To do'});await until(()=>!queue.hasPending());assert.equal(calls,0);queue.enqueue('a',{status:'Done'});await until(()=>!queue.hasPending());assert.equal(queue.errors().length,1);await queue.retry('a');await until(()=>!queue.hasPending());assert.equal(canonical.status,'Done');assert.equal(calls,1);assert.equal(queue.hasUnsaved(),false);
 }finally{queue.dispose();}
});
test('scope changes hide old intents, removed checklist items fail safely and discard drops unconfirmed work',async()=>{
 let scope='one',row=task('a');const queue=new TaskProgressQueue({scope:()=>scope,task:()=>row,change(){},reload:async()=>{},write:async()=>{throw Error('Conflict');}},1);
 try{queue.enqueue('a',{subtaskId:'one',done:true});scope='two';assert.equal(queue.optimistic(row).subtasks[0].done,false);queue.reset();assert.equal(queue.getSnapshot().length,0);queue.enqueue('a',{subtaskId:'one',done:true});await until(()=>!queue.hasPending());row={...row,subtasks:[]};await queue.retry('a');await until(()=>!queue.hasPending());assert.match(queue.errors()[0].message,/removed/);queue.discard('a');assert.equal(queue.hasUnsaved(),false);
 }finally{queue.dispose();}
});

test('a fresh click after a failure does not silently retry older unconfirmed fields',async()=>{
 let row=task('a'),fail=true;const queue=new TaskProgressQueue({scope:()=> 'scope',task:()=>row,change(){},reload:async()=>{},write:async(_id,body)=>{if(fail)throw Error('Offline');row={...row,...body,version:row.version+1};}},1);
 try{queue.enqueue('a',{subtaskId:'one',done:true});await until(()=>!queue.hasPending());assert.equal(queue.errors().length,1);fail=false;queue.enqueue('a',{subtaskId:'two',done:true});await until(()=>!queue.hasPending());assert.deepEqual(row.subtasks.map(item=>item.done),[false,true,false]);}finally{queue.dispose();}
});

test('checklist status completes and reopens the parent without overriding an unfinished hold',()=>{
 assert.equal(checklistStatus('To do',[{done:true},{done:true}]),'Done');
 assert.equal(checklistStatus('Done',[{done:false},{done:true}]),'In progress');
 assert.equal(checklistStatus('Done',[{done:false}]),'To do');
 assert.equal(checklistStatus('On Hold',[{done:true},{done:false}]),'On Hold');
 assert.equal(checklistStatus('In progress',[]),'In progress');
 const base=task('a');assert.equal(applyProgressView(base,{id:'a',scope:'scope',pending:true,failed:false,message:'',checks:{one:true,two:true,three:true}}).status,'Done');
});

test('member creation retains the To do transport rule while checked children determine stored completion',()=>{
 const row={...task('new'),status:'Done',subtasks:[{id:'one',title:'One',done:true}],projectId:'project',assignee:'member',date:'',time:'',description:'',priority:'Low'};
 const body=taskMutation(row,undefined,'Asia/Manila','Member');assert.equal(body.status,'To do');assert.equal(checklistStatus(body.status,body.subtasks),'Done');
});


test('details edits wait for progress, preserve latest checkbox values, and serialize later clicks',async()=>{
 let row={...task('a'),title:'Original',priority:'Low'},release,releaseEdit;
 const calls=[];const queue=new TaskProgressQueue({scope:()=> 'scope',task:()=>row,change(){},reload:async()=>{},write:async(_id,body)=>{calls.push(body);if(calls.length===1)await new Promise(resolve=>release=resolve);assert.equal(body.version,row.version);row={...row,...body,version:row.version+1};}},1);
 try{
 queue.enqueue('a',{subtaskId:'one',done:true});await until(()=>release);
 const base=queue.optimistic(row),desired={...base,title:'Edited immediately'};
 const edit=queue.runAfterProgress('a',async()=>{assert.equal(calls.length,1);assert.equal(queue.canRebase('a',base.version,row.version),true);const merged=rebaseTaskEdit(base,desired,row);await new Promise(resolve=>releaseEdit=resolve);const version=row.version;row={...merged,version:version+1};queue.recordVersion('a',version,row.version);return true;});
 assert.equal(row.title,'Original');release();await until(()=>releaseEdit);queue.enqueue('a',{subtaskId:'two',done:true});await sleep(15);assert.equal(calls.length,1);releaseEdit();assert.equal(await edit,true);await until(()=>!queue.hasPending());
 assert.equal(row.title,'Edited immediately');assert.deepEqual(row.subtasks.map(item=>item.done),[true,true,false]);assert.equal(calls[1].version,3);assert.equal(queue.canRebase('a',1,4),true);assert.equal(queue.canRebase('a',1,5),false);
 }finally{queue.dispose();}
});

test('rebase applies only explicit edits, preserves newer sibling checks and checklist titles',()=>{
 const base={...task('a'),description:'Before',priority:'Low'};
 const latest={...base,version:3,title:'Latest title',subtasks:base.subtasks.map(item=>({...item,title:item.title+' renamed',done:item.id==='two'}))};
 const desired={...base,description:'Edited',subtasks:base.subtasks.map(item=>({...item,done:item.id==='one'}))};
 const merged=rebaseTaskEdit(base,desired,latest);assert.equal(merged.version,3);assert.equal(merged.title,'Latest title');assert.equal(merged.description,'Edited');assert.deepEqual(merged.subtasks.map(item=>item.done),[true,true,false]);assert.equal(merged.subtasks[1].title,'Two renamed');
 const structure=rebaseTaskEdit(base,{...base,subtasks:[{...base.subtasks[1],title:'Explicit rename'}]},latest);assert.deepEqual(structure.subtasks,[{id:'two',title:'Explicit rename',done:true}]);
});

test('failed progress and scope reset cancel queued edits without writing metadata or hanging',async()=>{
 let scope='one',row=task('a'),release,edited=0;
 const queue=new TaskProgressQueue({scope:()=>scope,task:()=>row,change(){},reload:async()=>{},write:async()=>{await new Promise(resolve=>release=resolve);throw Error('Offline');}},1);
 try{queue.enqueue('a',{subtaskId:'one',done:true});await until(()=>release);const edit=queue.runAfterProgress('a',async()=>{edited++;return true;});release();assert.equal(await edit,false);assert.equal(edited,0);queue.discard('a');queue.enqueue('a',{subtaskId:'two',done:true});const canceled=queue.runAfterProgress('a',async()=>{edited++;return true;});scope='two';queue.reset();assert.equal(await canceled,false);assert.equal(edited,0);assert.equal(queue.canRebase('a',1,2),false);}finally{queue.dispose();}
});


test('version lineage uses the committed response and never bridges an intervening external edit',async()=>{
 let row=task('a');
 const queue=new TaskProgressQueue({scope:()=> 'scope',task:()=>row,change(){},reload:async()=>{},write:async(_id,body)=>{row={...row,...body,version:3,title:'External edit after our response'};return 2;}},1);
 try{queue.enqueue('a',{subtaskId:'one',done:true});await until(()=>!queue.hasPending());assert.equal(queue.canRebase('a',1,2),true);assert.equal(queue.canRebase('a',1,3),false);}finally{queue.dispose();}
});


test('offline clicks persist as intents, survive disposal, and reconcile against fresh metadata on reconnect',async()=>{
 let online=false,row=task('a'),writes=0,reads=0;
 const dependencies={scope:()=> 'account-company',online:()=>online,task:()=>row,change(){},reload:async()=>{reads++;row={...row,version:4,title:'Newer server title',subtasks:row.subtasks.map(item=>({...item,done:item.id==='two'}))};},write:async(_id,body)=>{writes++;assert.equal(body.version,4);row={...row,...body,version:5};return 5;}};
 let queue=new TaskProgressQueue(dependencies,1);
 queue.enqueue('a',{subtaskId:'one',done:true});await sleep(10);assert.equal(writes,0);assert.equal(queue.pending('a'),true);assert.equal(queue.errors().length,0);const saved=parseSavedProgress(JSON.stringify(queue.exportPending()));queue.dispose();
 queue=new TaskProgressQueue(dependencies,1);try{queue.restore(saved);assert.equal(queue.optimistic(row).subtasks[0].done,true);online=true;queue.connectionChanged(true);await until(()=>!queue.hasPending());assert.equal(reads,1);assert.equal(writes,1);assert.equal(row.title,'Newer server title');assert.deepEqual(row.subtasks.map(item=>item.done),[true,true,false]);assert.deepEqual(queue.exportPending(),[]);}finally{queue.dispose();}
});

test('recovery does not duplicate an acknowledged-late write or automatically overwrite a conflicting status',async()=>{
 let row={...task('a'),subtasks:[],status:'Done',version:2},writes=0;
 const queue=new TaskProgressQueue({scope:()=> 'account',task:()=>row,change(){},reload:async()=>{},write:async()=>{writes++;}},1);
 try{queue.restore([{id:'a',status:'Done',checks:{},baseStatus:'To do',updatedAt:1,retryable:true}]);queue.resume();await until(()=>!queue.hasPending());assert.equal(writes,0);assert.equal(queue.hasUnsaved(),false);
 row={...row,status:'On Hold'};queue.restore([{id:'a',status:'Done',checks:{},baseStatus:'To do',updatedAt:2,retryable:true}]);queue.resume();await until(()=>!queue.hasPending());assert.equal(writes,0);assert.match(queue.errors()[0].message,/changed elsewhere/);assert.equal(queue.exportPending()[0].retryable,false);queue.resume();await sleep(10);assert.equal(writes,0);
 }finally{queue.dispose();}
});

test('recovery parsers reject malformed data and drafts use account-company scoped keys',()=>{
 assert.deepEqual(parseSavedProgress('{broken'),[]);assert.deepEqual(parseSavedProgress(JSON.stringify([{id:'a',status:'Done',checks:{},updatedAt:1,retryable:true}])),[]);assert.deepEqual(parseSavedProgress(JSON.stringify([{id:'a',status:'Invalid',checks:{},updatedAt:1,retryable:true}])),[]);assert.deepEqual(parseSavedProgress(JSON.stringify([{id:'a',checks:{one:'yes'},updatedAt:1,retryable:true}])),[]);
 assert.notEqual(taskDraftKey('company-a:member'),taskDraftKey('company-b:member'));assert.notEqual(taskDraftKey('company-a:member'),taskDraftKey('company-a:admin'));assert.deepEqual(parseTaskDrafts('[{}]'),[]);assert.equal(parseTaskDrafts(JSON.stringify([{base:null,task:{...task('new'),description:'',assignee:'',project:'',date:'',time:'',priority:'Low'},updatedAt:1}])).length,1);
});


test('recovery bounds simultaneous reloads and preserves every journal record',async()=>{
 const rows=new Map(Array.from({length:6},(_,n)=>[String(n),{...task(String(n)),subtasks:[],status:'Done'}]));let active=0,maximum=0;const release=[];
 const queue=new TaskProgressQueue({scope:()=> 'scope',task:id=>rows.get(id),change(){},reload:async()=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>release.push(resolve));active--;},write:async()=>{throw Error('No duplicate write expected');}},1,3);
 try{queue.restore([...rows.keys()].map(id=>({id,status:'Done',baseStatus:'To do',checks:{},updatedAt:1,retryable:true})));queue.resume();await until(()=>release.length===3);assert.equal(maximum,3);for(let i=0;i<5&&queue.hasPending();i++){for(const resolve of release.splice(0))resolve();await sleep(10);}await until(()=>!queue.hasPending());assert.equal(maximum,3);const many=Array.from({length:1001},(_,n)=>({id:String(n),checks:{one:true},updatedAt:1,retryable:true}));assert.equal(parseSavedProgress(JSON.stringify(many)).length,1001);}finally{queue.dispose();}
});


test('opening a task does not create a draft for normalized defaults or plain rich text',()=>{
 const base={...task('a'),description:'Notes',assignee:'',project:'No project',date:'2026-12-15',time:'',priority:'Low',dueDate:'2026-12-16'};
 const normalized={...base,version:20,projectId:'',endDate:base.dueDate,endTime:'',phase:'',wbs:'',color:'blue',descriptionDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Notes'}]}]}};
 assert.equal(hasTaskDraftChanges(base,normalized),false);
 assert.deepEqual(parseTaskDrafts(JSON.stringify([{base,task:normalized,updatedAt:1}])),[]);
 assert.equal(hasTaskDraftChanges(base,{...normalized,title:'Edited title'}),true);
 assert.equal(hasTaskDraftChanges(base,{...normalized,descriptionDoc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Notes',marks:[{type:'bold'}]}]}]}}),true);
 assert.equal(hasTaskDraftChanges(base,{...normalized,subtasks:base.subtasks.map(item=>({...item,done:true}))}),true);
});
