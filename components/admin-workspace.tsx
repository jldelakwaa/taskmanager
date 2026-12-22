"use client";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { CompanySettings } from "./company-settings";
import dynamic from "next/dynamic";
import { RichTextLoading } from "./rich-text-loading";
import { ClientDetails } from "./dispatch-fields";
import { emptySite, matchingClients, type Site } from "@/lib/dispatch";
import { ClientPicker } from "./client-picker";
import { useSchedule } from "./use-schedule";
import { workspaceToday } from "@/lib/workspace-client";
import { ProjectsPanel } from "./projects-panel";
import { TeamPanel } from "./team-panel";
import { AdminOverview } from "./dashboard-overview";
import { FormDialog, FormDialogFooter } from "./form-dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Label } from "./ui/label";
import { FormField, RequiredMark } from "./form-field";
import { SearchPicker } from "./ui/search-picker";
import { NativeSelect } from "./ui/native-select";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import {
  Check,
  Settings2,
  UserCheck,
  UserRound,
  X,
} from "lucide-react";
import { useWorkspaceData } from "./workspace-data";
import { localId } from "@/lib/local-id";
import { AccountRequests } from "./account-requests";
import type { AccessRole, Member, Project } from "@/lib/workspace-directory";

const RichTextEditor = dynamic(() => import("./rich-text-editor").then(m=>m.RichTextEditor), {
  ssr:false,loading:()=><RichTextLoading />
});

export type AdminSection = "overview" | "users" | "accounts" | "projects" | "settings";
const clean = (value: string) => value.trim().replace(/\s+/g, " ");

export function AdminWorkspace({ section, projectId }: { section: AdminSection; projectId?:string }) {
  const { directory, saveDirectory, remote, saving, conflict, role: viewerRole, error: dataError } = useWorkspaceData();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editingMember, setEditingMember] = useState<Member | null | undefined>(
    undefined,
  );
  const [editingProject, setEditingProject] = useState<
    Project | null | undefined
  >(undefined);
  const settingsVersion = useRef<number | undefined>(undefined);
  const activeAdmins = directory.members.filter(
    (member) => member.active && member.accessRole === "Admin",
  ).length;
  async function saveMember(member: Member) {
    setError("");
    if (
      directory.members.some(
        (item) =>
          item.id !== member.id &&
          item.email.trim().toLowerCase() === member.email.trim().toLowerCase(),
      )
    ) {
      setError("A member with this email already exists.");
      return;
    }
    const previous = directory.members.find((item) => item.id === member.id);
    if (
      previous?.active &&
      previous.accessRole === "Admin" &&
      (!member.active || member.accessRole !== "Admin") &&
      activeAdmins <= 1
    ) {
      setError("Keep at least one active administrator.");
      return;
    }
    const next = editingMember
      ? directory.members.map((item) => (item.id === member.id ? member : item))
      : [...directory.members, member];
    if (!await saveDirectory({ ...directory, members: next })) {
      setError("Unable to save. Check that browser storage is available.");
      return;
    }
    setEditingMember(undefined);
    setMessage(
      remote ? "Workspace member saved." : "Sample member saved. No account or email invitation was created.",
    );
  }
  async function toggleMember(member: Member) {
    setError("");
    if (member.active && member.accessRole === "Admin" && activeAdmins <= 1) {
      setError("Keep at least one active administrator.");
      return false;
    }
    if (
      !await saveDirectory({
        ...directory,
        members: directory.members.map((item) =>
          item.id === member.id ? { ...item, active: !item.active } : item,
        ),
      })
    ) {
      setError("Unable to save. Check browser storage.");
      return false;
    }
    setMessage(
      remote ? `Member ${member.active ? "deactivated; sessions revoked" : "reactivated"}.` : `Sample member ${member.active ? "deactivated" : "reactivated"}. Real account access is unchanged.`,
    );
    return true;
  }
  async function saveProject(project: Project) {
    setError("");
    if (
      directory.projects.some(
        (item) =>
          item.id !== project.id &&
          clean(item.name).toLowerCase() === clean(project.name).toLowerCase(),
      )
    ) {
      setError("A project with this name already exists.");
      return;
    }
    const next = editingProject
      ? directory.projects.map((item) =>
          item.id === project.id ? project : item,
        )
      : [...directory.projects, project];
    if (!await saveDirectory({ ...directory, projects: next })) {
      setError("Unable to save. Check browser storage.");
      return;
    }
    setEditingProject(undefined);
    setMessage(remote ? "Project saved." : "Sample project saved. It is available when creating a task.");
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const name = clean(String(form.get("name") ?? ""));
    if (!name) {
      reportFieldError(namedField(event.currentTarget,"name"),"Enter a company name.");
      return;
    }
    if (
      !await saveDirectory({
        ...directory,
        settings: {
          ...directory.settings,
          version: settingsVersion.current ?? directory.settings.version,
          name,
          ...(remote?{logoUrl:String(form.get("logoUrl")||"").trim()}:{}),
          description: clean(String(form.get("description") ?? "")),
          weekStartsOn: form.get("weekStartsOn") as "Sunday" | "Monday",
        },
      })
    ) {
      setError("Unable to save. Check browser storage.");
      return;
    }
    settingsVersion.current = undefined;
    setMessage(remote ? "Workspace settings saved for the team." : "Workspace settings saved in this browser.");
  }

  if (remote && viewerRole !== "Admin") return <div className="space-y-4 rounded-xl border border-border bg-card p-6 text-card-foreground [&>h2]:text-lg [&>h2]:font-semibold [&>p]:text-sm [&>p]:text-muted-foreground"><h2>Administrator access required</h2><p>Your company role has changed. Return to your work to continue.</p><Button variant="outline" asChild><Link href="/enter?context=company">Back to your work</Link></Button></div>;
  return (
    <div className="space-y-5" aria-busy={saving}>
      {message && (
        <div className="flex items-center gap-3 rounded-lg border border-border bg-secondary p-3 text-sm text-secondary-foreground" role="status">
          <Check size={16} />
          {message}
          <Button variant="ghost" size="icon" className="ml-auto"
            aria-label="Dismiss confirmation"
            title="Dismiss confirmation"
            onClick={() => setMessage("")}
          >
            <X size={15} />
          </Button>
        </div>
      )}
      {error && editingMember === undefined && editingProject === undefined && (
        <div className="rounded-lg border border-destructive/30 bg-card p-4 text-sm text-destructive" role="alert">
          {error}
        </div>
      )}
      {section === "accounts" && <AccountRequests />}
      {section === "overview" && <AdminOverview />}
      {section === "users" && <TeamPanel
        onEdit={(member) => { setError(""); setEditingMember(member); }}
        onToggle={toggleMember}
        error={dataError || error}
      />}
      {section === "projects" && (
        <ProjectsPanel projectId={projectId} onEdit={(project) => { setError(""); setEditingProject(project); }} />
      )}
      {section === "settings" && (
        <section className="space-y-5 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6">
          <header className="flex items-start gap-3 [&_h2]:text-lg [&_h2]:font-semibold [&_p]:mt-1 [&_p]:text-sm [&_p]:text-muted-foreground">
            <span className="text-primary">
              <Settings2 size={22} />
            </span>
            <div>
              <h2>Company settings</h2>
              {!remote && <p>Demo settings</p>}
            </div>
          </header>
          <form aria-busy={saving} onSubmit={saveSettings} onChangeCapture={() => { settingsVersion.current ??= directory.settings.version; }} className="grid min-w-0 gap-5"><fieldset disabled={saving} className="grid min-w-0 gap-5">
            <Label className="grid min-w-0 gap-2">
              <span className="flex items-center gap-1">Company name<RequiredMark /></span>
              <Input
                name="name"
                required
                maxLength={70}
                defaultValue={directory.settings.name}
              />
            </Label>
            <Label className="grid min-w-0 gap-2">
              Description
              <Textarea
                name="description"
                rows={3}
                maxLength={300}
                defaultValue={directory.settings.description}
              />
            </Label>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Label className="grid min-w-0 gap-2">
                Calendar week starts on
                <NativeSelect
                  name="weekStartsOn"
                  defaultValue={directory.settings.weekStartsOn}
                >
                  <option>Sunday</option>
                  <option>Monday</option>
                </NativeSelect>
              </Label>
              <Label className="grid min-w-0 gap-2">
                Time zone
                <Input readOnly value={directory.settings.timezone || "Asia/Manila"} />
              </Label>
            </div>
            {remote&&<Label className="grid min-w-0 gap-2">Company logo URL<Input name="logoUrl" maxLength={2048} defaultValue={directory.settings.logoUrl||""} placeholder="https://example.com/logo.png"/><span className="text-xs font-normal leading-relaxed text-muted-foreground">Use an HTTPS image URL. Leave blank to display the company name.</span></Label>}
            {remote && conflict && <Button variant="outline" type="button" disabled={saving} onClick={() => window.location.reload()}>Discard draft and reload</Button>}
            <footer>
              <Button  type="submit" disabled={saving}>
                <Check size={16} />
                Save settings
              </Button>
            </footer>
          </fieldset></form>
          {remote&&<CompanySettings section="ownership"/>}
        </section>
      )}
      {editingMember !== undefined && (
        <MemberDialog
          member={editingMember}
          error={dataError || error}
          onClose={() => {
            setEditingMember(undefined);
            setError("");
          }}
          onSave={saveMember}
        />
      )}
      {editingProject !== undefined && (
        <ProjectDialog
          project={editingProject}
          error={dataError || error}
          onClose={() => {
            setEditingProject(undefined);
            setError("");
          }}
          onSave={saveProject}
        />
      )}
    </div>
  );
}

function MemberDialog({
  member,
  error,
  onClose,
  onSave,
}: {
  member: Member | null;
  error: string;
  onClose: () => void;
  onSave: (member: Member) => Promise<void>;
}) {
  const { remote, saving, conflict, refresh } = useWorkspaceData();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = clean(String(form.get("name") ?? ""));
    if (!name && !remote) { reportFieldError(namedField(event.currentTarget,"name"),"Enter a name."); return; }
    await onSave({
      ...member,
      id: member?.id ?? localId(),
      name: name || "Registered member",
      email: String(form.get("email")).trim().toLowerCase(),
      role: clean(String(form.get("job") ?? "")),
      accessRole: form.get("accessRole") as AccessRole,
      active: member?.active ?? true,
      color: member?.color ?? "blue",
      initials: name
        .split(" ")
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase(),
    });
  }
  return (
    <FormDialog title={remote ? member ? "Edit member access" : "Add registered member" : member ? "Edit sample member" : "Add sample member"} closeLabel="Close member editor" busy={saving} onClose={onClose}>
      <form onSubmit={submit} className="space-y-5">
        {(!remote || member) && <FormField label="Full name"><Input
            name="name"
            readOnly={remote}
            required
            maxLength={100}
            defaultValue={member?.name}
            autoFocus
          />
        </FormField>}
        <FormField label={remote ? "Registered email" : "Email (demo)"} description={remote && !member ? "Existing account; no invitation email." : undefined}>
          <Input
            name="email"
            readOnly={remote && Boolean(member)}
            required
            type="email"
            maxLength={254}
            defaultValue={member?.email}
          />
        </FormField>
        <div className={remote ? "hidden" : "grid gap-4 sm:grid-cols-2"}>
          {!remote && <FormField label="Job title"><Input name="job" maxLength={80} defaultValue={member?.role} />
          </FormField>}
          {remote ? <input type="hidden" name="accessRole" value="Member" /> : <FormField label="Demo role"><NativeSelect
              name="accessRole"
              defaultValue={member?.accessRole ?? "Member"}
            >
              {member?.accessRole === "Admin" ? <option value="Admin">Company Admin</option> : <option>Member</option>}
            </NativeSelect>
          </FormField>}
        </div>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        {conflict && <Button variant="outline" type="button" onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</Button>}
        <FormDialogFooter>

          <Button type="submit" disabled={saving} aria-busy={saving}>
            <UserCheck size={16} />
            Save member
          </Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}

function ProjectDialog({
  project,
  error,
  onClose,
  onSave,
}: {
  project: Project | null;
  error: string;
  onClose: () => void;
  onSave: (project: Project) => Promise<void>;
}) {
  const { directory, remote, saving, conflict, refresh } = useWorkspaceData();
  const {data,error:clientsError,reload}=useSchedule(remote ? workspaceToday(directory.settings.timezone) : "");
  const clients=data?.resources.filter(r=>r.kind==="client" && (r.active || r.id===project?.clientId)) || [];
  const [clientName,setClientName]=useState(project?.clientName || "");
  const [clientId,setClientId]=useState(project?.clientId || "");
  const [site,setSite]=useState<Site | null>(null);
  const [description,setDescription]=useState(project?.description || "");
  const [descriptionDoc,setDescriptionDoc]=useState(project?.descriptionDoc || null);
  const matches=clientId ? [] : matchingClients(data?.resources || [],clientName);
  const selected=clientId ? clients.find(c=>c.id===clientId) : matches.length===1 && matches[0].active ? matches[0] : undefined;
  const sites=selected?.details.sites || [];
  const savedAddress=project?.siteAddress || "";
  const currentSite=site || sites.find(s=>s.site===savedAddress) || {...emptySite,site:savedAddress};
  const options=savedAddress && !site && !sites.some(s=>s.site===savedAddress) && sites.length ? [currentSite,...sites] : sites;

  const id = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = remote ? clean(String(form.get("name") ?? "")) : project?.name ?? clean(String(form.get("name") ?? ""));
    if (!name) { reportFieldError(namedField(event.currentTarget,"name"),"Enter a project name."); return; }
    const startDate=String(form.get("startDate") || ""),targetDate=String(form.get("targetDate") || "");
    if(startDate && targetDate && targetDate<startDate) {reportFieldError(namedField(event.currentTarget,"targetDate"),"Target finish must be on or after project start.");return;}
    await onSave({
      ...project,
      id: project?.id ?? localId(),
      name,
      description:description.trim(),descriptionDoc,
      archived: project?.archived ?? false,
      managerId:String(form.get("managerId") || ""),status:project ? form.get("projectStatus") as NonNullable<Project["status"]> : "Planning",startDate,targetDate,
      clientId:selected?.id || clientId,clientName:selected?.name || clean(clientName),siteAddress:currentSite.site,construction:project?.construction ?? true,
    });
  }
  return (
    <FormDialog title={project ? "Edit project details" : "Create a project"} closeLabel="Close project editor" busy={saving} fallbackFocus={()=>document.querySelector<HTMLElement>(project ? `[data-project-edit="${CSS.escape(project.id)}"]` : "[data-project-create]")} onClose={onClose} className="sm:max-w-2xl">
      <form onSubmit={submit} className="space-y-5">
        <FormField label="Project name">
          <Input id={`${id}-name`} name="name" required maxLength={80} defaultValue={project?.name} readOnly={!remote && Boolean(project)} autoFocus />
        </FormField>
        <FormField label="Description">
          <RichTextEditor doc={descriptionDoc} text={description} disabled={saving} onChange={(doc,text)=>{setDescriptionDoc(doc);setDescription(text);}} />
        </FormField>
        {remote ? <div className="space-y-1.5 rounded-lg border border-border bg-card px-3 py-2">
          <ClientPicker inline loading={!data && !clientsError} clients={clients} clientName={clientName} clientId={selected?.id || clientId} disabled={saving || !data} reload={reload} onSelect={client=>{
            setClientId(client?.id || "");
            setClientName(client?.name || "");
            setSite(client?.details.sites?.[0] || emptySite);
          }}/>
          {matches.length>1 && <p role="alert" className="text-sm text-destructive">Several clients share this name. Choose a client to link this project.</p>}
          <ClientDetails value={currentSite} sites={options} onSite={saving ? undefined : setSite}/>
          {clientsError && <p role="alert">{clientsError} <Button type="button" variant="link" onClick={reload}>Retry</Button></p>}
        </div> : <FormField label="Client"><Input name="clientName" maxLength={160} value={clientName} onChange={e=>setClientName(e.target.value)} disabled={saving}/></FormField>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Project start"><Input name="startDate" type="date" defaultValue={project?.startDate || ""} disabled={saving} /></FormField>
          <FormField label="Target finish"><Input name="targetDate" type="date" defaultValue={project?.targetDate || ""} disabled={saving} data-revalidate-with="startDate" /></FormField>
        </div>
        {project && <FormField label="Project status"><NativeSelect name="projectStatus" defaultValue={project.status || "Planning"} disabled={saving}>{["Planning","In progress","On hold","Completed"].map(status=><option key={status}>{status}</option>)}</NativeSelect></FormField>}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {conflict && <Button variant="outline" type="button" disabled={saving} onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</Button>}
        <FormDialogFooter spread controlsClassName="gap-2 max-[380px]:grid max-[380px]:grid-cols-1 max-[380px]:[&>button]:justify-self-end">
          <FormField label="Project manager" variant="footer">
            <SearchPicker
              compact
              icon={<UserRound aria-hidden className="size-3.5 shrink-0" />}
              name="managerId"
              aria-label="Project manager"
              title="Choose project manager"
              searchLabel="Search members"
              closeLabel="Close manager picker"
              defaultValue={project?.managerId || ""}
              noneLabel="Unassigned"
              disabled={saving}
              options={directory.members
                .filter(member => member.active || member.id === project?.managerId)
                .map(member => ({ value: member.id, label: member.name }))}
            />
          </FormField>
          <Button type="submit" disabled={saving} pending={saving} pendingLabel="Saving…"><Check aria-hidden="true" />Save project</Button>
        </FormDialogFooter>
      </form>
    </FormDialog>
  );
}
