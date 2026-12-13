"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { StatusScreen } from "./status-screen";
import { Button } from "./ui/button";
import Link from "next/link";
import { DIRECTORY_EVENT, DIRECTORY_KEY, parseDirectory, type AccessRole, type Directory } from "@/lib/workspace-directory";
import { parseTasks, readStoredTasks, subscribeToTasks, storeTasks, STORAGE_KEY, type Task } from "@/lib/preview-tasks";
import { loadWorkspace, taskMutation, applySavedTask, type TaskRow, workspaceRequest, WorkspaceRequestError, type WorkspaceSnapshot } from "@/lib/workspace-client";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceLoading } from "./workspace-loading";

type Data = {
  directory: Directory; tasks: Task[]; remote: boolean; role: AccessRole; userId: string | null;
  saving: boolean; refreshing: boolean; error: string; conflict: boolean;
  refresh: () => Promise<void>;
  saveDirectory: (value: Directory) => Promise<boolean>;
  saveTasks: (tasks: Task[]) => Promise<boolean>;
  setTaskArchived: (id: string, version: number, archived: boolean) => Promise<boolean>;
};
const Context = createContext<Data | null>(null);
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback); window.addEventListener(DIRECTORY_EVENT, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(DIRECTORY_EVENT, callback); };
}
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
    try { storeTasks(value, taskKey); setError(""); return true; }
    catch { setError("Your browser could not save this change. Allow browser storage and try again."); return false; }
  }
  return <Context value={{ directory, tasks, remote: false, role: "Admin", userId: null, saving: false, refreshing: false, error, conflict: false, refresh: async () => {}, saveDirectory, saveTasks, setTaskArchived: async () => false }}>{children}</Context>;
}
function RemoteData({ children, initialSnapshot }: { children: ReactNode; initialSnapshot?: WorkspaceSnapshot }) {
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(initialSnapshot ?? null);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(!initialSnapshot);
  const busy = useRef(false);
  const generation = useRef(0);
  const initialRequest = useRef<Promise<WorkspaceSnapshot> | null>(null);
  const refreshRequest = useRef<Promise<WorkspaceSnapshot> | null>(null);
  const refresh = useCallback(async (afterMutation = false) => {
    // A committed write must be followed by a read started after that write,
    // even if a focus-triggered read was already in flight.
    if (afterMutation && refreshRequest.current) await refreshRequest.current.catch(() => {});
    const current = ++generation.current;
    const request = refreshRequest.current ??= loadWorkspace();
    try {
      const next = await request;
      if (generation.current !== current) return;
      setSnapshot(next); setError(""); setConflict(false);
    } catch (cause) {
      if (generation.current !== current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load the workspace.");
      if (cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setSnapshot(null);
    } finally {
      if (refreshRequest.current === request) refreshRequest.current = null;
      if (generation.current === current) setRefreshing(false);
    }
  }, []);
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
    const onFocus = () => { if (!busy.current) { setRefreshing(true); void refresh(); } };
    window.addEventListener("focus", onFocus);
    return () => { requestGeneration.current++; window.removeEventListener("focus", onFocus); };
  }, [refresh, initialSnapshot]);

  async function mutate<T,>(action: () => Promise<T>, apply?: (result: T) => void) {
    if (busy.current) return false;
    busy.current = true; setSaving(true); setError(""); setConflict(false);
    try {
      const result = await action();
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
      setError(cause instanceof Error ? cause.message : "Unable to save. Please try again.");
      setConflict(cause instanceof WorkspaceRequestError && cause.status === 409);
      if (cause instanceof WorkspaceRequestError && [401, 403].includes(cause.status)) setSnapshot(null);
      return false;
    } finally { busy.current = false; setSaving(false); }
  }
  if (!snapshot && refreshing) return <WorkspaceLoading />;
  if (!snapshot) return <StatusScreen className="workspace-data-state" title="Unable to load your team’s data" description="We couldn’t load your company records. Try again to reconnect.">
    {error && <p role="alert" className="text-destructive wrap-anywhere">{error}</p>}
    {!refreshing && <Button onClick={() => { setRefreshing(true); void refresh(); }}>Try again</Button>}
    <div className="flex flex-wrap items-center gap-3"><Button variant="outline" asChild><Link href="/sign-in">Sign In</Link></Button><SignOutButton /></div>
  </StatusScreen>;

  async function saveTasks(next: Task[]) {
    if (!snapshot) return false;
    const changed = next.filter(task => JSON.stringify(task) !== JSON.stringify(snapshot.tasks.find(old => old.id === task.id)));
    if (!changed.length && next.length === snapshot.tasks.length) return true;
    if (changed.length !== 1 || next.length < snapshot.tasks.length) { setError("Save one task at a time."); return false; }
    const task = changed[0]; const old = snapshot.tasks.find(item => item.id === task.id);
    return mutate(() => workspaceRequest<TaskRow>(old ? `/tasks/${encodeURIComponent(task.id)}` : "/tasks", old ? "PATCH" : "POST",
      taskMutation(task, old, snapshot.directory.settings.timezone || "Asia/Manila", snapshot.role)),
      row => setSnapshot(current => current ? applySavedTask(current, row, task.id) : current));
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
          name: project.name, description: project.description, archived: project.archived, version: project.version,
        });
      }
      return workspaceRequest("", "PATCH", { name: next.settings.name, description: next.settings.description, timezone: next.settings.timezone,
        weekStartsOn: next.settings.weekStartsOn, logoUrl:next.settings.logoUrl, version: next.settings.version });
    });
  }
  return <Context value={{ directory: snapshot.directory, tasks: snapshot.tasks, remote: true, role: snapshot.role, userId: snapshot.userId, saving, refreshing, error, conflict, refresh: async () => { setRefreshing(true); await refresh(); }, saveTasks, saveDirectory,
    setTaskArchived: (id, version, archived) => mutate(() => workspaceRequest(`/tasks/${encodeURIComponent(id)}`, "PATCH", { version, archived })) }}>{children}</Context>;
}
export function useWorkspaceData() {
  const value = useContext(Context);
  if (!value) throw new Error("Workspace data provider is required.");
  return value;
}
export function useWorkspaceTasks() { return useWorkspaceData().tasks; }
