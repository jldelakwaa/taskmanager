"use client";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { CompanySettings } from "./company-settings";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  ArchiveRestore,
  UserRoundMinus,
  UserRoundCheck,
  ArrowUpRight,
  Check,
  CheckCheck,
  FolderClosed,
  Pencil,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  UserCheck,
  X,
} from "lucide-react";
import { useWorkspaceData, useWorkspaceTasks } from "./workspace-data";
import { localId } from "@/lib/local-id";
import { AccountRequests } from "./account-requests";
import type { AccessRole, Member, Project } from "@/lib/workspace-directory";

export type AdminSection = "overview" | "users" | "accounts" | "projects" | "settings";
const tabs = [
  { id: "users", label: "Team", href: "/admin/users", icon: Users },
  { id: "projects", label: "Projects", href: "/admin/projects", icon: FolderClosed },
  { id: "settings", label: "Settings", href: "/admin/settings", icon: Settings2 },
] as const;
const clean = (value: string) => value.trim().replace(/\s+/g, " ");

export function AdminWorkspace({ section }: { section: AdminSection }) {
  const { directory, saveDirectory, remote, saving, conflict, role: viewerRole, error: dataError } = useWorkspaceData();
  const tasks = useWorkspaceTasks();
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editingMember, setEditingMember] = useState<Member | null | undefined>(
    undefined,
  );
  const [editingProject, setEditingProject] = useState<
    Project | null | undefined
  >(undefined);
  const [archived, setArchived] = useState(false);
  const settingsVersion = useRef<number | undefined>(undefined);
  const activeAdmins = directory.members.filter(
    (member) => member.active && member.accessRole === "Admin",
  ).length;
  const members = directory.members.filter(
    (member) =>
      (role === "all" || member.accessRole === role) &&
      `${member.name} ${member.email} ${member.role}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const projects = directory.projects.filter(
    (project) =>
      (archived || !project.archived) &&
      `${project.name} ${project.description}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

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
      return;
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
      return;
    }
    setMessage(
      remote ? `Member ${member.active ? "deactivated; sessions revoked" : "reactivated"}.` : `Sample member ${member.active ? "deactivated" : "reactivated"}. Real account access is unchanged.`,
    );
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
  async function toggleProject(project: Project) {
    setError("");
    if (
      !remote && !project.archived &&
      directory.projects.filter((item) => !item.archived).length <= 1
    ) {
      setError("Keep at least one active project for new tasks.");
      return;
    }
    if (
      !await saveDirectory({
        ...directory,
        projects: directory.projects.map((item) =>
          item.id === project.id ? { ...item, archived: !item.archived } : item,
        ),
      })
    ) {
      setError("Unable to save. Check browser storage.");
      return;
    }
    setMessage(
      project.archived
        ? "Project restored."
        : "Project archived. Existing tasks are preserved.",
    );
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

  if (remote && viewerRole !== "Admin") return <div className="workspace-empty"><h2>Administrator access required</h2><p>Your company role has changed. Return to your work to continue.</p><Link href="/enter?context=company">Back to your work</Link></div>;
  return (
    <div className="workspace-page-stack" aria-busy={saving}>
      {message && (
        <div className="workspace-success" role="status">
          <Check size={16} />
          {message}
          <button
            aria-label="Dismiss confirmation"
            onClick={() => setMessage("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {error && editingMember === undefined && editingProject === undefined && (
        <div className="workspace-notice" role="alert">
          {error}
        </div>
      )}
      {section === "accounts" && <AccountRequests />}
      {section === "overview" && (
        <>
          <div className="stats-grid admin-stats">
            {[
              {
                label: "Team members",
                value: directory.members.length,
                icon: Users,
                note: `${directory.members.filter((member) => member.active).length} active members`,
              },
              {
                label: "Administrators",
                value: activeAdmins,
                icon: ShieldCheck,
                note: "",
              },
              {
                label: "Active projects",
                value: directory.projects.filter((project) => !project.archived)
                  .length,
                icon: FolderClosed,
                note: "",
              },
              {
                label: "Tasks",
                value: tasks.length,
                icon: CheckCheck,
                note: `${tasks.filter((task) => task.status === "Done").length} completed tasks`,
              },
            ].map((stat) => (
              <article className="stat-card" key={stat.label}>
                <div className="stat-card-top">
                  <span>{stat.label}</span>
                  <span className="stat-icon stat-blue">
                    <stat.icon size={19} />
                  </span>
                </div>
                <strong>{String(stat.value).padStart(2, "0")}</strong>
                {stat.note && <span className="stat-note">{stat.note}</span>}
              </article>
            ))}
          </div>
          <section className="workspace-panel">
            <header>
              <div>
                <h2>Manage your team</h2>
              </div>
            </header>
            <div className="admin-shortcuts">
              {tabs.map((tab) => (
                <Link key={tab.id} href={tab.href}>
                  <tab.icon size={23} />
                  <h3>{tab.label}</h3>
                  <span>
                    Manage <ArrowUpRight size={15} />
                  </span>
                </Link>
              ))}
            </div>
          </section>
          <section className="workspace-panel">
            <header>
              <div>
                <h2>Team roles</h2>
              </div>
            </header>
            <div className="admin-role-summary">
              {["Admin", "Member"].map((item) => (
                <div key={item}>
                  <span className={`access-role role-${item.toLowerCase()}`}>
                    {item === "Admin" ? "Company Admin" : "Member"}
                  </span>
                  <strong>
                    {
                      directory.members.filter(
                        (member) => member.accessRole === item,
                      ).length
                    }
                  </strong>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
      {section === "users" && (
        <section className="workspace-panel admin-table-panel">
          <div className="workspace-section-toolbar">
            <div>
              <h2>Members</h2>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setError("");
                setEditingMember(null);
              }}
            >
              <Plus size={16} />
              {remote ? "Add member" : "Add sample member"}
            </button>
          </div>
          <div className="workspace-section-toolbar filter-toolbar">
            <label className="workspace-search">
              <Search size={15} />
              <input
                aria-label="Search members"
                placeholder="Search name or email…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              aria-label="Filter by role"
              value={role}
              onChange={(event) => setRole(event.target.value)}
            >
              <option value="all">All roles</option>
              {["Admin", "Member"].map((item) => (
                <option key={item} value={item}>{item === "Admin" ? "Company Admin" : "Member"}</option>
              ))}
            </select>
          </div>
          <div className="admin-table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Assigned tasks</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div className="admin-member">
                        <span className={`avatar avatar-${member.color}`}>
                          {member.initials}
                        </span>
                        <span>
                          <strong>{member.name}</strong>
                          <small>{member.email}</small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <span
                        className={`access-role role-${member.accessRole.toLowerCase()}`}
                      >
                        {member.accessRole === "Admin" ? "Company Admin" : "Member"}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`member-state ${member.active ? "active" : "inactive"}`}
                      >
                        <i />
                        {member.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td>
                      {
                        tasks.filter((task) => task.assignee === member.id)
                          .length
                      }
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        {!remote && <button
                          aria-label={`Edit ${member.name}`}
                          title={`Edit ${member.name}`}
                          onClick={() => {
                            setError("");
                            setEditingMember(member);
                          }}
                        >
                          <Pencil size={14} />
                        </button>}
                        <button
                          aria-label={`${member.active ? "Deactivate" : "Reactivate"} ${member.name}`}
                          title={member.accessRole === "Admin" ? "Hand over company administration before deactivating this account" : `${member.active ? "Deactivate" : "Reactivate"} ${member.name}`}
                          disabled={saving || member.accessRole === "Admin"}
                          onClick={() => toggleMember(member)}
                        >
                          {member.active ? <UserRoundMinus size={16} /> : <UserRoundCheck size={16} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!members.length && (
            <div className="workspace-empty">
              <Users size={26} />
              <h3>No matching members</h3>
              <p>Try another search or role filter.</p>
            </div>
          )}
        </section>
      )}
      {section === "projects" && (
        <>
          <div className="workspace-section-toolbar">
            <div>
              <h2>A space for every kind of work.</h2>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setError("");
                setEditingProject(null);
              }}
            >
              <Plus size={16} />
              New project
            </button>
          </div>
          <div className="workspace-section-toolbar">
            <label className="workspace-search">
              <Search size={15} />
              <input
                aria-label="Search projects"
                placeholder="Find a project…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <label className="workspace-checkbox">
              <input
                type="checkbox"
                checked={archived}
                onChange={(event) => setArchived(event.target.checked)}
              />
              Include archived
            </label>
          </div>
          <div className="directory-grid">
            {projects.map((project) => {
              const assigned = tasks.filter(
                (task) => task.project === project.name,
              );
              const done = assigned.filter(
                (task) => task.status === "Done",
              ).length;
              return (
                <article
                  className="directory-card project-card"
                  key={project.id}
                >
                  <div className="directory-card-top">
                    <span className="workspace-panel-symbol">
                      <FolderClosed size={22} />
                    </span>
                    <span
                      className={`member-state ${project.archived ? "inactive" : "active"}`}
                    >
                      <i />
                      {project.archived ? "Archived" : "Active"}
                    </span>
                  </div>
                  <h3>{project.name}</h3>
                  <p>
                    {project.description ||
                      "A shared space for your team's tasks."}
                  </p>
                  <div className="directory-card-stats">
                    <span>{assigned.length} tasks</span>
                    <span>{done} completed</span>
                  </div>
                  <div className="directory-progress">
                    <span
                      style={{
                        width: `${assigned.length ? (done / assigned.length) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <footer>
                    <button
                      className="secondary-button record-icon-action"
                      aria-label={`Edit ${project.name}`}
                      title={`Edit ${project.name}`}
                      onClick={() => {
                        setError("");
                        setEditingProject(project);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      className="secondary-button record-icon-action"
                      aria-label={`${project.archived ? "Restore" : "Archive"} ${project.name}`}
                      title={`${project.archived ? "Restore" : "Archive"} ${project.name}`}
                      onClick={() => toggleProject(project)}
                    >
                      {project.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
          {!projects.length && (
            <div className="workspace-empty">
              <FolderClosed size={26} />
              <h3>No matching projects</h3>
              <p>Try another search or include archived projects.</p>
            </div>
          )}
        </>
      )}
      {section === "users" && remote && <><CompanySettings/><AccountRequests/></>}
      {section === "settings" && (
        <section className="workspace-panel workspace-settings-panel">
          <header>
            <span className="workspace-panel-symbol">
              <Settings2 size={22} />
            </span>
            <div>
              <h2>Company settings</h2>
              <p>
                {remote ? "Applies to everyone on your team." : "Saved in this browser for the demo."}
              </p>
            </div>
          </header>
          <form onSubmit={saveSettings} onChangeCapture={() => { settingsVersion.current ??= directory.settings.version; }} className="workspace-settings-form">
            <label>
              Company name
              <input
                name="name"
                required
                maxLength={70}
                defaultValue={directory.settings.name}
              />
            </label>
            <label>
              Description
              <textarea
                name="description"
                rows={3}
                maxLength={300}
                defaultValue={directory.settings.description}
              />
            </label>
            <div className="form-row">
              <label>
                Calendar week starts on
                <select
                  name="weekStartsOn"
                  defaultValue={directory.settings.weekStartsOn}
                >
                  <option>Sunday</option>
                  <option>Monday</option>
                </select>
              </label>
              <label>
                Time zone
                <input readOnly value={directory.settings.timezone || "Asia/Manila"} />
              </label>
            </div>
            {remote&&<label>Company logo URL<input name="logoUrl" maxLength={2048} defaultValue={directory.settings.logoUrl||""} placeholder="https://example.com/logo.png"/><span className="workspace-form-note">Use an HTTPS image URL. Leave blank to display the company name.</span></label>}
            {remote && conflict && <button className="secondary-button" type="button" disabled={saving} onClick={() => window.location.reload()}>Discard draft and reload</button>}
            <footer>
              <button className="primary-button" type="submit" disabled={saving}>
                <Check size={16} />
                Save settings
              </button>
            </footer>
          </form>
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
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
    <dialog
      ref={ref}
      className="task-dialog directory-dialog"
      onCancel={event => { if (saving) event.preventDefault(); else onClose(); }}
      aria-labelledby="member-dialog-title"
    >
      <form onSubmit={submit}>
        <header>
          <div>
            <h2 id="member-dialog-title">
              {remote ? member ? "Edit member access" : "Add registered member" : member ? "Edit sample member" : "Add sample member"}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close member editor"
            disabled={saving}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        {(!remote || member) && <label>
          Full name
          <input
            name="name"
            readOnly={remote}
            required
            maxLength={100}
            defaultValue={member?.name}
            autoFocus
          />
        </label>}
        <label>
          {remote ? "Registered email" : "Email (demo)"}
          <input
            name="email"
            readOnly={remote && Boolean(member)}
            required
            type="email"
            maxLength={254}
            defaultValue={member?.email}
          />
        </label>
        <div className="form-row">
          {!remote && <label>
            Job title
            <input name="job" maxLength={80} defaultValue={member?.role} />
          </label>}
          {remote ? <input type="hidden" name="accessRole" value="Member" /> : <label>
            Demo role
            <select
              name="accessRole"
              defaultValue={member?.accessRole ?? "Member"}
            >
              {member?.accessRole === "Admin" ? <option value="Admin">Company Admin</option> : <option>Member</option>}
            </select>
          </label>}
        </div>
        {error && (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        <p className="workspace-form-note">
          {remote ? "Use an existing account. No invitation is sent."
            : "Demo entry only."}
        </p>
        {conflict && <button className="secondary-button" type="button" onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</button>}
        <footer>
          <button type="button" className="secondary-button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            <UserCheck size={16} />
            Save member
          </button>
        </footer>
      </form>
    </dialog>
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
  const { remote, saving, conflict, refresh } = useWorkspaceData();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = remote ? clean(String(form.get("name") ?? "")) : project?.name ?? clean(String(form.get("name") ?? ""));
    if (!name) { reportFieldError(namedField(event.currentTarget,"name"),"Enter a project name."); return; }
    await onSave({
      ...project,
      id: project?.id ?? localId(),
      name,
      description: clean(String(form.get("description") ?? "")),
      archived: project?.archived ?? false,
    });
  }
  return (
    <dialog
      ref={ref}
      className="task-dialog directory-dialog"
      onCancel={event => { if (saving) event.preventDefault(); else onClose(); }}
      aria-labelledby="project-dialog-title"
    >
      <form onSubmit={submit}>
        <header>
          <div>
            <h2 id="project-dialog-title">
              {project ? "Edit project details" : "Create a project"}
            </h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Close project editor"
            disabled={saving}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <label>
          Project name
          <input
            name="name"
            required
            maxLength={80}
            defaultValue={project?.name}
            readOnly={!remote && Boolean(project)}
            autoFocus
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={4}
            maxLength={300}
            defaultValue={project?.description}
          />
        </label>
        {error && (
          <p className="dialog-error" role="alert">
            {error}
          </p>
        )}
        {conflict && <button className="secondary-button" type="button" onClick={() => { onClose(); void refresh(); }}>Discard draft and reload</button>}
        <footer>
          <button className="secondary-button" type="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            <Check size={16} />
            Save project
          </button>
        </footer>
      </form>
    </dialog>
  );
}
