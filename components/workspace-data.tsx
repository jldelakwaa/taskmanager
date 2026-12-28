"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { StatusScreen } from "./status-screen";
import { Button } from "./ui/button";
import Link from "next/link";
import { DIRECTORY_EVENT, DIRECTORY_KEY, parseDirectory, type AccessRole, type Directory } from "@/lib/workspace-directory";
import { parseTasks, readStoredTasks, subscribeToTasks, storeTasks, STORAGE_KEY, type Task } from "@/lib/preview-tasks";
import { loadWorkspace, taskMutation, applySavedTask, type TaskRow, workspaceRequest, WorkspaceRequestError, mapTaskRow, mergePeriodSnapshot, mergeProjectTasks, summarizeTasks, workspaceToday, type WorkspaceSummary, type WorkspaceSnapshot } from "@/lib/workspace-client";
import {moveProjectRow} from "@/lib/project-order.mjs";
import {ProgressRecovery} from "@/lib/task-progress-recovery";
import {rebaseTaskEdit} from "@/lib/task-edit";
import {checklistStatus} from "@/lib/task-checklist-status.mjs";
import { applyProgressView,TaskProgressQueue, type ProgressChange } from "@/lib/task-progress-queue";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceLoading } from "./workspace-loading";

type Data = {
  directory: Directory; tasks: Task[]; remote: boolean; role: AccessRole; userId: string | null;
  saving: boolean; refreshing: boolean; error: string; conflict: boolean;
  refresh: () => Promise<void>;
  saveDirectory: (value: Directory) => Promise<boolean>;
  moveTask: (project:string,rows:Task[],from:number,to:number)=>Promise<boolean>;
  saveTasks: (tasks: Task[], baseTask?:Task) => Promise<boolean>;
  enqueueProgress:(id:string,change:ProgressChange)=>void;
  progressPending:(id:string,subtaskId?:string)=>boolean;
  syncStatus:string;
  progressErrors:{id:string;title:string;message:string}[];
  retryProgress:(id:string)=>Promise<void>;
  discardProgress:(id:string)=>void;
  notificationUnread: number;
  loadingTasks: boolean;
  ensureMonth: (month: string) => Promise<boolean>;
  projectLoaded: (id: string) => boolean; projectStale: (id: string) => boolean;
  loadProject: (id: string, force?: boolean) => Promise<boolean>;
  loadTask: (id: string) => Promise<Task | null>;
  summaryFor: (month: string) => WorkspaceSummary | null;
};
const Context = createContext<Data | null>(null);
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback); window.addEventListener(DIRECTORY_EVENT, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(DIRECTORY_EVENT, callback); };
}
function subscribeNetwork(callback:()=>void){window.addEventListener("online",callback);window.addEventListener("offline",callback);return ()=>{window.removeEventListener("online",callback);window.removeEventListener("offline",callback);};}
function read(key: string) { try { return localStorage.getItem(key); } catch { return null; } }

export function WorkspaceDataProvider({ children, scope = "workspace", remote = false, initialSnapshot }: { children: ReactNode; scope?: "public" | "workspace"; remote?: boolean; initialSnapshot?: WorkspaceSnapshot }) {
  return remote ? <RemoteData initialSnapshot={initialSnapshot}>{children}</RemoteData> : <DemoData scope={scope}>{children}</DemoData>;
}
function DemoData({ children, scope }: { children: ReactNode; scope: "public" | "workspace" }) {
  const directoryKey = scope === "public" ? "coliconstruct-public-directory-v1" : DIRECTORY_KEY;
  const taskKey = scope === "public" ? "coliconstruct-public-tasks-v1" : STORAGE_KEY;
  const readDirectory = useCallback(() => read(directoryKey), [directoryKey]);
  const readTasks = useCallback(() => readStoredTasks(taskKey), [taskKey]);
  const directoryRaw = useSyncExternalStore(subscribe, readDirectory, () => null);
  const taskRaw = useSyncExternalStore(subscribeToTasks, readTasks, () => null);
  const directory = useMemo(() => parseDirectory(directoryRaw), [directoryRaw]);
  const tasks = useMemo(() => parseTasks(taskRaw), [taskRaw]);
  const [error, setError] = useState("");
  async function saveDirectory(value: Directory) {
    try { localStorage.setItem(directoryKey, JSON.stringify(value)); window.dispatchEvent(new Event(DIRECTORY_EVENT)); setError(""); return true; }
    catch { setError("Your browser could not save this change. Allow browser storage and try again."); return false; }
  }
  async function saveTasks(value: Task[]) {
    try { storeTasks(value.map(task=>({...task,status:checklistStatus(task.status,task.subtasks)})), taskKey); setError(""); return true; }
    catch { setError("Your browser could not save this change. Allow browser storage and try again."); return false; }
  }
  const moveTask: Data["moveTask"] = (_,rows,from,to) => {
    const order = new Map(moveProjectRow(rows,from,to).map((task,i)=>[task.id,String(i+1)]));
    return saveTasks(tasks.map(task=>order.has(task.id)?{...task,wbs:order.get(task.id)}:task));
  };
  return <Context value={{ moveTask,directory, tasks, remote: false, role: "Admin", userId: null, saving: false, refreshing: false, error, conflict: false, refresh: async () => {}, notificationUnread: 0, loadingTasks: false, ensureMonth: async () => true, projectLoaded: () => true, projectStale: () => false, loadProject: async () => true, loadTask: async id => tasks.find(task => task.id === id) || null, summaryFor: month => summarizeTasks(tasks,month,workspaceToday(directory.settings.timezone)), saveDirectory, saveTasks,enqueueProgress:(id,change)=>{const latest=readStoredTasks(taskKey);const rows=parseTasks(latest);void saveTasks(rows.map(task=>task.id!==id ? task : "status" in change ? {...task,status:change.status} : {...task,subtasks:task.subtasks?.map(item=>item.id===change.subtaskId ? {...item,done:change.done} : item)}));},progressPending:()=>false,syncStatus:"",progressErrors:[],retryProgress:async()=>{},discardProgress:()=>{} }}>{children}</Context>;
}
function RemoteData({ children, initialSnapshot }: { children: ReactNode; initialSnapshot?: WorkspaceSnapshot }) {
  const [snapshot, setSnapshotState] = useState<WorkspaceSnapshot | null>(initialSnapshot ?? null);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(!initialSnapshot);
  const snapshotRef = useRef(snapshot);
  const setSnapshot=useCallback((value:WorkspaceSnapshot | null | ((current:WorkspaceSnapshot | null)=>WorkspaceSnapshot | null))=>{const next=typeof value === "function" ? value(snapshotRef.current) : value;snapshotRef.current=next;setSnapshotState(next);},[]);
  const alive=useRef(true);
  const activeMonth = useRef(initialSnapshot?.period?.month);
  const loadedMonths = useRef(new Set(initialSnapshot?.period ? [initialSnapshot.period.month] : []));
  const projectFetchedAt=useRef(new Map<string,number>());
  const projectRequests = useRef(new Map<string,Promise<boolean>>());
  const periodRequests = useRef(new Map<string, Promise<boolean>>());
  const [loadingTasks,setLoadingTasks] = useState(false);
  const busy = useRef(false);
  const mutationTail=useRef<Promise<unknown>>(Promise.resolve());
  const generation = useRef(0);
  const initialRequest = useRef<Promise<WorkspaceSnapshot> | null>(null);
  const refreshRequest = useRef<Promise<WorkspaceSnapshot> | null>(null);
  const recoveryRef=useRef<ProgressRecovery|null>(null);
  const [storageFailed,setStorageFailed]=useState(false);
  const online=useSyncExternalStore(subscribeNetwork,()=>navigator.onLine,()=>true);
  const [progress]=useState(()=>new TaskProgressQueue());
  useEffect(()=>{
    const scope=()=>{const current=snapshotRef.current;return current ? `${current.directory.settings.companyId}:${current.userId}:${current.role}` : "";};
    progress.configure({
    scope,online:()=>navigator.onLine,
    task:id=>snapshotRef.current?.tasks.find(task=>task.id===id),
    write:async(id,body)=>{
      const startedScope=scope();
      const row=await workspaceRequest<TaskRow>(`/tasks/${encodeURIComponent(id)}`,"PATCH",body,AbortSignal.timeout(20_000));
      if(!alive.current || scope()!==startedScope)return;
      generation.current++;refreshRequest.current=null;setRefreshing(false);
      setSnapshot(current=>current ? applySavedTask(current,row,id) : current);
      return row.version;
    },
    reload:async id=>{
      const startedScope=scope();const row=await workspaceRequest<TaskRow>(`/tasks/${encodeURIComponent(id)}`,"GET",undefined,AbortSignal.timeout(20_000));
      if(!alive.current || scope()!==startedScope)return;
      generation.current++;refreshRequest.current=null;
      if(row.archived_at){setSnapshot(current=>current ? applySavedTask(current,row,id) : current);throw new WorkspaceRequestError(409,"This task is no longer active. Discard its unsaved checkbox changes.");}
      setSnapshot(current=>current ? current.tasks.some(task=>task.id===id) ? applySavedTask(current,row,id) : {...current,tasks:[...current.tasks,mapTaskRow(row,current.directory)]} : current);
    },
    change:()=>{const recovery=recoveryRef.current;if(recovery?.scope===scope())recovery.save(progress.exportPending());},
    fatal:(id,cause)=>{if(cause instanceof WorkspaceRequestError && [401,403].includes(cause.status))setSnapshot(null);else if(cause instanceof WorkspaceRequestError && cause.status===404)setSnapshot(current=>current ? {...current,tasks:current.tasks.filter(task=>task.id!==id)} : current);},
    });
  },[progress,setSnapshot]);
  const progressView=useSyncExternalStore(progress.subscribe,progress.getSnapshot,progress.getSnapshot);
  const progressScope=snapshot ? `${snapshot.directory.settings.companyId}:${snapshot.userId}:${snapshot.role}` : "";
  const previousProgressScope=useRef(progressScope);
  useEffect(()=>{if(previousProgressScope.current!==progressScope){progress.reset();previousProgressScope.current=progressScope;}},[progressScope,progress]);
  useEffect(()=>{
    alive.current=true;progress.activate();
    const preventLoss=(event:BeforeUnloadEvent)=>{if(progress.hasUnsaved()){event.preventDefault();event.returnValue="";}};
    window.addEventListener("beforeunload",preventLoss);
    return ()=>{alive.current=false;window.removeEventListener("beforeunload",preventLoss);progress.dispose();};
  },[progress]);
  useEffect(()=>{
    if(!progressScope)return;
    const recovery=new ProgressRecovery(progressScope,rows=>{progress.restore(rows);if(navigator.onLine)progress.resume();},setStorageFailed);
    recoveryRef.current=recovery;void recovery.start();
    const connection=()=>{if(navigator.onLine)setError(message=>message.startsWith("You’re offline.") ? "" : message);progress.connectionChanged(navigator.onLine);};
    const retry=()=>{if(navigator.onLine)progress.resume();};
    const interval=setInterval(retry,15_000);
    window.addEventListener("online",connection);window.addEventListener("offline",connection);
    return ()=>{recovery.close();if(recoveryRef.current===recovery)recoveryRef.current=null;clearInterval(interval);window.removeEventListener("online",connection);window.removeEventListener("offline",connection);};
  },[progressScope,progress]);
  const refresh = useCallback(async (afterMutation = false,forceProjects = false) => {
    // A committed write must be followed by a read started after that write,
    // even if a focus-triggered read was already in flight.
    if (afterMutation && refreshRequest.current) await refreshRequest.current.catch(() => {});
    const current = ++generation.current;
    const request = refreshRequest.current ??= loadWorkspace(activeMonth.current);
    try {
      const next = await request;
      if (generation.current !== current) return;
      loadedMonths.current = new Set(next.period ? [next.period.month] : []);
      setSnapshot(current => {
        const merged=mergePeriodSnapshot(current,next);
        const stale=(merged.loadedProjects || []).filter(id=>{
          const before=current?.summary?.projects[id],after=next.summary?.projects[id];
          return forceProjects || Date.now()-(projectFetchedAt.current.get(id) || 0)>=60_000 || before?.total!==after?.total || before?.done!==after?.done;
        });
        return {...merged,staleProjects:[...new Set([...(merged.staleProjects || []),...stale])]};
      }); setError(""); setConflict(false);
    } catch (cause) {
      if (generation.current !== current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load the workspace.");
      if (cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setSnapshot(null);
    } finally {
      if (refreshRequest.current === request) refreshRequest.current = null;
      if (generation.current === current) setRefreshing(false);
    }
  }, [setSnapshot]);
  const ensureMonth = useCallback(async (month: string) => {
    if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
    activeMonth.current = month;
    if (loadedMonths.current.has(month)) return true;
    const pending = periodRequests.current.get(month);if (pending) return pending;
    let started = generation.current;
    setLoadingTasks(true);
    const request = (async () => {
      try {
        let next = await loadWorkspace(month);
        if (generation.current !== started) {started=generation.current;next=await loadWorkspace(month);}
        if (generation.current !== started) {setError("Tasks changed while loading. Refresh to load this month.");return false;}
        const previous=snapshotRef.current;
        if (previous && (previous.role !== next.role || previous.userId !== next.userId || previous.directory.settings.companyId !== next.directory.settings.companyId)) loadedMonths.current.clear();
        setSnapshot(current => generation.current === started ? mergePeriodSnapshot(current,next) : current);
        loadedMonths.current.add(month);setError("");return true;
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load this month's tasks.");if(cause instanceof WorkspaceRequestError && [401,403].includes(cause.status)) setSnapshot(null);return false; }
      finally { periodRequests.current.delete(month);setLoadingTasks(periodRequests.current.size > 0); }
    })();
    periodRequests.current.set(month,request);return request;
  }, [setSnapshot]);
  const loadProject = useCallback(async (id: string,force=false) => {
    if(!force && snapshotRef.current?.loadedProjects?.includes(id) && !snapshotRef.current?.staleProjects?.includes(id)) return true;
    const existing=projectRequests.current.get(id);if(existing) return existing;
    const request=(async() => {
      try {
        for(let attempt=0;attempt<2;attempt++) {
          const started=generation.current;
          const rows: TaskRow[]=[];let cursor: string | null=null;
          do {
            const page: {items:TaskRow[];nextCursor:string|null}=await workspaceRequest<{items:TaskRow[];nextCursor:string|null}>(`/tasks?project=${encodeURIComponent(id)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
            rows.push(...page.items);cursor=page.nextCursor;
          } while(cursor);
          if(started !== generation.current) continue;
          projectFetchedAt.current.set(id,Date.now());
          setSnapshot(current => current && generation.current === started ? mergeProjectTasks(current,id,rows) : current);
          return true;
        }
        setError("Tasks changed while loading. Retry the project list.");return false;
      } catch(cause) {
        setError(cause instanceof Error ? cause.message : "Could not load project tasks.");
        if(cause instanceof WorkspaceRequestError && [401,403].includes(cause.status)) setSnapshot(null);
        return false;
      } finally {projectRequests.current.delete(id);}
    })();
    projectRequests.current.set(id,request);return request;
  },[setSnapshot]);
  const loadTask = useCallback(async (id: string) => {
    const started=snapshotRef.current;
    try {
      const row = await workspaceRequest<TaskRow>(`/tasks/${encodeURIComponent(id)}`);
      const current = snapshotRef.current;if (!alive.current || !current || current.directory.settings.companyId!==started?.directory.settings.companyId || current.userId!==started?.userId || current.role!==started?.role || (current.role !== "Admin" && row.assignee_id !== current.userId)) return null;
      if(row.archived_at)throw new WorkspaceRequestError(409,"This task is no longer active.");
      const incoming = mapTaskRow(row,current.directory);
      const known=current.tasks.find(task=>task.id===id);
      const task=known && (known.version || 0)>(incoming.version || 0) ? known : incoming;
      setSnapshot(value => value ? { ...value,tasks: [...value.tasks.filter(item => item.id !== task.id),task] } : value);
      return progress.optimistic(task);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Task is unavailable.");return null; }
  }, [setSnapshot,progress]);
  useEffect(() => {
    const requestGeneration = generation;
    const current = ++requestGeneration.current;
    const request = initialSnapshot ? null : initialRequest.current ??= loadWorkspace();
    request?.then(next => {
      if (requestGeneration.current === current) { setSnapshot(next); setError(""); }
    }).catch(cause => {
      if (requestGeneration.current === current) setError(cause instanceof Error ? cause.message : "Unable to load the workspace.");
    }).finally(() => {
      if (initialRequest.current === request) initialRequest.current = null;
      if (requestGeneration.current === current) setRefreshing(false);
    });
    const onFocus = () => { if (!busy.current && !progress.hasPending()) { setRefreshing(true); void refresh(); } };
    window.addEventListener("focus", onFocus);
    return () => { requestGeneration.current++; window.removeEventListener("focus", onFocus); };
  }, [refresh, initialSnapshot,progress,setSnapshot]);

  async function performMutation<T,>(action: () => Promise<T>, apply?: (result: T) => void) {
    const startedScope=progressScope;
    const stillCurrent=()=>{const value=snapshotRef.current;return alive.current && !!value && `${value.directory.settings.companyId}:${value.userId}:${value.role}`===startedScope;};
    busy.current = true; setSaving(true); setError(""); setConflict(false);
    try {
      const result = await action();
      if(!stillCurrent())return false;
      if (apply) {
        // A task response already contains the committed row/version. Invalidate any
        // older in-flight snapshot so it cannot overwrite the confirmed result.
        generation.current++;
        refreshRequest.current = null;
        setRefreshing(false);
        apply(result);
      } else {
        // Directory/role changes still require a full authoritative snapshot.
        setRefreshing(true); await refresh(true);
      }
      return true;
    } catch (cause) {
      if(!stillCurrent())return false;
      setError(cause instanceof Error ? cause.message : "Unable to save. Please try again.");
      setConflict(cause instanceof WorkspaceRequestError && cause.status === 409);
      if (cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setSnapshot(null);
      return false;
    } finally { busy.current = false; setSaving(false); }
  }
  function mutate<T,>(action:()=>Promise<T>,apply?:(result:T)=>void){
    const scope=progressScope;
    const job=mutationTail.current.then(()=>{
      const current=snapshotRef.current;
      if(!alive.current||!current||`${current.directory.settings.companyId}:${current.userId}:${current.role}`!==scope)return false;
      return performMutation(action,apply);
    });
    mutationTail.current=job.catch(()=>false);return job;
  }
  if (!snapshot && refreshing) return <WorkspaceLoading />;
  if (!snapshot) return <StatusScreen className="workspace-data-state" title="Unable to load your team’s data" description="We couldn’t load your company records. Try again to reconnect.">
    {error && <p role="alert" className="text-destructive wrap-anywhere">{error}</p>}
    {!refreshing && <Button onClick={() => { setRefreshing(true); void refresh(); }}>Try again</Button>}
    <div className="flex flex-wrap items-center gap-3"><Button variant="outline" asChild><Link href="/sign-in">Sign In</Link></Button><SignOutButton /></div>
  </StatusScreen>;

  async function saveTasks(next: Task[], baseTask?:Task) {
    if (!snapshot) return false;
    const content=(task:Task | undefined)=>task ? JSON.stringify({...task,version:undefined}) : "";
    const canonical=next.map(task=>{const base=snapshot.tasks.find(old=>old.id===task.id);return base && progress.pending(task.id) && content(task)===content(progress.optimistic(base)) ? base : task;});
    const changed = baseTask ? next.filter(task=>task.id===baseTask.id) : canonical.filter(task => content(task)!==content(snapshot.tasks.find(old => old.id === task.id)));
    if (!changed.length && next.length === snapshot.tasks.length) return true;
    if (changed.length !== 1 || next.length < snapshot.tasks.length) { setError("Save one task at a time."); return false; }
    const desired=changed[0],base=baseTask || snapshot.tasks.find(item=>item.id===desired.id);
    if(!navigator.onLine){setError("You’re offline. Try saving again when connected.");return false;}
    const saved=await progress.runAfterProgress(desired.id,()=>mutate(async()=>{
      const current=snapshotRef.current!;
      const latest=current.tasks.find(item=>item.id===desired.id);
      if(base && (!latest || !progress.canRebase(desired.id,base.version,latest.version)))throw new WorkspaceRequestError(409,"This task changed. Reload before saving.");
      const task=base && latest ? rebaseTaskEdit(base,desired,latest) : desired;
      if(latest && content(task)===content(latest))return null;
      const row=await workspaceRequest<TaskRow>(base ? `/tasks/${encodeURIComponent(task.id)}` : "/tasks",base ? "PATCH" : "POST",taskMutation({...task,seriesVersions:desired.seriesVersions},latest,current.directory.settings.timezone || "Asia/Manila",current.role));
      const active=snapshotRef.current;
      if(alive.current && active?.directory.settings.companyId===current.directory.settings.companyId && active?.userId===current.userId && active?.role===current.role)progress.recordVersion(task.id,latest?.version,row.version);return row;
    },row=>{if(row)setSnapshot(current=>{
      if (!current) return current;
      const first=applySavedTask(current,row,desired.id);
      return (row.occurrences || []).reduce((state,copy)=>applySavedTask(state,copy,copy.id),first);
    });} ));
    if(saved && desired.seriesVersions) await refresh();
    return saved;
  }
  async function saveDirectory(next: Directory) {
    if (!snapshot) return false;
    const old = snapshot.directory;
    const members = next.members.filter(item => JSON.stringify(item) !== JSON.stringify(old.members.find(previous => previous.id === item.id)));
    const projects = next.projects.filter(item => JSON.stringify(item) !== JSON.stringify(old.projects.find(previous => previous.id === item.id)));
    const settingsChanged = JSON.stringify(next.settings) !== JSON.stringify(old.settings);
    if (!members.length && !projects.length && !settingsChanged) return true;
    if (members.length + projects.length + Number(settingsChanged) !== 1) { setError("Save one change at a time."); return false; }
    return mutate(async () => {
      if (members.length) {
        const member = members[0]; const existing = old.members.find(item => item.id === member.id);
        const user = existing || await workspaceRequest<{ id: string }>("/member-lookup", "POST", { email: member.email });
        return workspaceRequest(`/members/${encodeURIComponent(user.id)}`, "PUT", { role: member.accessRole, active: member.active, version: member.version });
      }
      if (projects.length) {
        const project = projects[0]; const existing = old.projects.find(item => item.id === project.id);
        return workspaceRequest(existing ? `/projects/${encodeURIComponent(project.id)}` : "/projects", existing ? "PATCH" : "POST", {
          managerId:project.managerId || null,status:project.status || "Planning",startDate:project.startDate || null,targetDate:project.targetDate || null,clientId:project.clientId || null,clientName:project.clientName || "",siteAddress:project.siteAddress || "",construction:project.construction ?? true,name: project.name, description: project.description, descriptionDoc:project.descriptionDoc, archived: project.archived, version: project.version,
        });
      }
      return workspaceRequest("", "PATCH", { name: next.settings.name, description: next.settings.description, timezone: next.settings.timezone,
        weekStartsOn: next.settings.weekStartsOn, logoUrl:next.settings.logoUrl, version: next.settings.version });
    });
  }
  const moveTask: Data["moveTask"] = (project,rows,from,to) => {
    const source=rows[from],target=rows[to];
    const moveTask={from,to,id:source.id,target:target.id,version:source.version,targetVersion:target.version,count:rows.length};
    return mutate(()=>workspaceRequest<TaskRow[]>("/projects/"+encodeURIComponent(project),"PATCH",{moveTask}),
      result=>setSnapshot(current=>current ? mergeProjectTasks(current,project,result) : current));
  };
  return <Context value={{ moveTask,directory: snapshot.directory, tasks: snapshot.tasks.map(task=>applyProgressView(task,progressView.find(view=>view.id===task.id&&view.scope===progressScope))), remote: true, role: snapshot.role, userId: snapshot.userId, saving, refreshing, error, conflict, notificationUnread: snapshot.notificationUnread || 0, loadingTasks, ensureMonth, loadTask, loadProject, projectLoaded: id => !!snapshot.loadedProjects?.includes(id), projectStale:id=>!!snapshot.staleProjects?.includes(id), summaryFor: month => snapshot.summaries?.[month] || (snapshot.summary?.month === month ? snapshot.summary : null), refresh: async () => { setRefreshing(true); await refresh(false,true); }, saveTasks, saveDirectory,enqueueProgress:(id,change)=>progress.enqueue(id,change),progressPending:(id,subtaskId)=>progressView.some(view=>view.id===id&&view.scope===progressScope&&view.pending&&(!subtaskId||Object.hasOwn(view.checks,subtaskId))),syncStatus:storageFailed ? "Device recovery unavailable. Keep this page open until changes save." : !online ? (progressView.some(view=>view.scope===progressScope&&view.pending) ? "Offline · Changes saved on this device" : "Offline") : progressView.some(view=>view.scope===progressScope&&view.waiting) ? "Reconnecting…" : "",progressErrors:progressView.filter(view=>view.scope===progressScope&&view.failed&&!view.pending).map(view=>({id:view.id,title:snapshot.tasks.find(task=>task.id===view.id)?.title || "Task",message:view.message})),retryProgress:id=>progress.retry(id),discardProgress:id=>progress.discard(id) }}>{children}</Context>;
}
export function useWorkspaceData() {
  const value = useContext(Context);
  if (!value) throw new Error("Workspace data provider is required.");
  return value;
}
export function useWorkspaceTasks() { return useWorkspaceData().tasks; }
