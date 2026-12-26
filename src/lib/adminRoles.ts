// Admin roles and permissions. The database enforces these
// (migration 20261226130000); this file only mirrors the defaults
// so the dashboard can hide what a role cannot do. Hiding is never
// the security: every RPC and policy re-checks server side.

export type AdminRole = "owner" | "admin" | "moderator" | "support" | "viewer";

export const ADMIN_ROLES: { id: AdminRole; label: string; help: string }[] = [
  { id: "owner", label: "Owner", help: "Full access, including managing admins." },
  { id: "admin", label: "Admin", help: "Everything except managing admins." },
  { id: "moderator", label: "Moderator", help: "Reports, blocking users and hiding jobs." },
  { id: "support", label: "Support", help: "Support messages only." },
  { id: "viewer", label: "Viewer", help: "Read only. Can see numbers and lists, change nothing." },
];

export const ADMIN_PERMISSIONS = [
  ["stats_view", "See overview numbers"],
  ["users_view", "See users"],
  ["users_contact_view", "See private email and CV details"],
  ["users_block", "Block and unblock users"],
  ["users_delete", "Delete users"],
  ["users_verify_feature", "Verify and feature users"],
  ["users_notify", "Send notifications to users"],
  ["reports_manage", "Handle reports"],
  ["support_manage", "Handle and reply to support"],
  ["jobs_manage", "Hide, feature and delete jobs"],
  ["applications_view", "See applications"],
  ["export_data", "Export CSV data"],
  ["admins_manage", "Add and remove admins, see audit log"],
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number][0];
export type PermissionMap = Partial<Record<AdminPermission, boolean>>;

const ALL: AdminPermission[] = ADMIN_PERMISSIONS.map(([key]) => key);

export function defaultPermissions(role: AdminRole): Record<AdminPermission, boolean> {
  const granted: Record<AdminRole, AdminPermission[]> = {
    owner: ALL,
    admin: ALL.filter((p) => p !== "admins_manage"),
    moderator: [
      "stats_view", "users_view", "users_block",
      "reports_manage", "jobs_manage", "applications_view",
    ],
    support: ["support_manage"],
    viewer: [
      "stats_view", "users_view", "applications_view",
    ],
  };
  return Object.fromEntries(
    ALL.map((p) => [p, granted[role].includes(p)]),
  ) as Record<AdminPermission, boolean>;
}

/** Role defaults with the admin's custom toggles on top. Owner is always full. */
export function effectivePermissions(
  role: AdminRole | null | undefined,
  custom: PermissionMap | null | undefined,
): Record<AdminPermission, boolean> {
  if (!role) {
    return Object.fromEntries(ALL.map((p) => [p, false])) as Record<AdminPermission, boolean>;
  }
  if (role === "owner") return defaultPermissions("owner");
  const base = defaultPermissions(role);
  for (const key of ALL) {
    if (typeof custom?.[key] === "boolean") base[key] = custom[key] as boolean;
  }
  // Only an owner manages admins; a custom toggle cannot grant it.
  base.admins_manage = false;
  // Hard caps: support hires can never block or delete users, and
  // moderators/viewers can never delete users, whatever toggles say.
  if (role === "support") {
    base.users_block = false;
    base.users_delete = false;
    base.users_verify_feature = false;
    base.users_notify = false;
    base.jobs_manage = false;
    base.reports_manage = false;
  }
  if (role === "moderator" || role === "viewer") base.users_delete = false;
  if (role === "viewer") {
    base.users_block = false;
    base.users_verify_feature = false;
    base.users_notify = false;
    base.reports_manage = false;
    base.support_manage = false;
    base.jobs_manage = false;
  }
  return base;
}

export function roleLabel(role: string | null | undefined): string {
  return ADMIN_ROLES.find((r) => r.id === role)?.label ?? "Admin";
}
