// Stored company roles stay compatible with existing memberships.
export const companyLanding = (role) =>
  role === "Admin" ? "/admin" : "/tasks";
export const companyRoleLabel = (role) =>
  role === "Admin" ? "Company Admin" : "Member";
export function companyNavigation(role) {
  return role === "Admin"
    ? [
        { href: "/admin", label: "Overview", icon: "overview" },
        { href: "/admin/projects", label: "Projects", icon: "projects" },
        { href: "/tasks", label: "Tasks", icon: "tasks" },
        { href: "/admin/availability", label: "Availability", icon: "availability" },
        { href: "/admin/directory", label: "People & Vehicles", icon: "directory" },
        { href: "/admin/users", label: "Team", icon: "team" },
        { href: "/reports", label: "Reports", icon: "reports" },
        { href: "/admin/settings", label: "Settings", icon: "settings" },
      ]
    : [
        { href: "/tasks", label: "My tasks", icon: "tasks" },
        { href: "/reports", label: "My reports", icon: "reports" },
      ];
}
