// Pure helpers for the CEO admin dashboard. Kept out of the page so
// search, filters, numbers and the activity feed are unit tested
// without rendering. All labels are plain English for the owner.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose DB rows, narrowed at use
export type AdminRow = Record<string, any>;

export interface AdminAuthUser {
  user_id: string;
  email: string | null;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
  auth_created_at: string | null;
}

export interface AdminUser extends AdminRow {
  email: string | null;
  emailConfirmed: boolean;
  lastSignInAt: string | null;
  authCreatedAt: string | null;
  displayName: string;
  typeLabel: string;
  isEmployer: boolean;
}

/** Employer accounts carry hiring/employer/recruiter role spellings. */
export function isEmployerRole(role: string | null | undefined): boolean {
  return ["hiring", "employer", "hirer", "recruiter"].includes(
    (role ?? "").toLowerCase(),
  );
}

export function userTypeLabel(role: string | null | undefined): string {
  if (isEmployerRole(role)) return "Employer";
  if ((role ?? "").toLowerCase() === "job_seeker") return "Job seeker";
  return role ? role.replace(/_/g, " ") : "Not set";
}

/**
 * Merge profile rows with the admin-only auth overview (email,
 * confirmation, last sign-in). Profiles without an auth row still
 * show, with email unknown, so nobody silently disappears.
 */
export function mergeAdminUsers(
  profiles: AdminRow[],
  authUsers: AdminAuthUser[],
): AdminUser[] {
  const byId = new Map(authUsers.map((a) => [a.user_id, a]));
  return profiles.map((p) => {
    const auth = byId.get(p.user_id);
    return {
      ...p,
      email: auth?.email ?? null,
      emailConfirmed: Boolean(auth?.email_confirmed_at),
      lastSignInAt: auth?.last_sign_in_at ?? null,
      authCreatedAt: auth?.auth_created_at ?? null,
      displayName:
        p.full_name || p.company_name || auth?.email || "No name yet",
      typeLabel: userTypeLabel(p.role),
      isEmployer: isEmployerRole(p.role),
    };
  });
}

export type UserTypeFilter = "all" | "job_seeker" | "employer";
export type UserStatusFilter = "all" | "verified" | "unverified" | "blocked";

export function filterAdminUsers(
  users: AdminUser[],
  query: string,
  type: UserTypeFilter,
  status: UserStatusFilter,
): AdminUser[] {
  const q = query.trim().toLowerCase();
  return users.filter((u) => {
    if (type === "employer" && !u.isEmployer) return false;
    if (type === "job_seeker" && u.isEmployer) return false;
    if (status === "verified" && !u.emailConfirmed) return false;
    if (status === "unverified" && u.emailConfirmed) return false;
    if (status === "blocked" && !u.is_suspended) return false;
    if (!q) return true;
    const haystack = [
      u.displayName, u.email, u.full_name, u.company_name,
      u.location, u.company_location, u.typeLabel,
    ].filter(Boolean).join(" ").toLowerCase();
    return q.split(/\s+/).every((word) => haystack.includes(word));
  });
}

export function matchesSearch(row: AdminRow, query: string, fields: string[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = fields
    .map((f) => row[f])
    .filter((v) => v !== null && v !== undefined)
    .join(" ")
    .toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}

/** Plain words for application statuses, same as users see. */
export function applicationStatusLabel(status: string | null | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "new":
    case "pending":
      return "Applied";
    case "viewed":
      return "Viewed";
    case "shortlisted":
      return "Shortlisted";
    case "rejected":
      return "Not selected";
    case "withdrawn":
      return "Withdrawn";
    case "hired":
      return "Hired";
    default:
      return status ? status.replace(/_/g, " ") : "Applied";
  }
}

export function reportReasonLabel(reason: string | null | undefined): string {
  switch ((reason ?? "").toLowerCase()) {
    case "spam":
      return "Spam";
    case "harassment":
      return "Harassment";
    case "inappropriate_content":
      return "Inappropriate content";
    case "fake_job_scam":
      return "Fake job or scam";
    case "other":
      return "Other";
    default:
      return reason ? reason.replace(/_/g, " ") : "Report";
  }
}

export function jobStateLabel(job: AdminRow, now = new Date()): string {
  if (job.hidden_from_feed || job.is_hidden) return "Hidden";
  if (job.expires_at && new Date(job.expires_at) < now) return "Expired";
  if (!job.is_public) return "Not public";
  return "Live";
}

export function payLabel(job: AdminRow): string | null {
  if (job.salary) return String(job.salary);
  if (job.pay_amount == null) return null;
  const currency = job.pay_currency === "EUR" || !job.pay_currency
    ? "€"
    : `${job.pay_currency} `;
  const max = job.pay_amount_max ? ` to ${currency}${job.pay_amount_max}` : "";
  const period = job.pay_period ? ` / ${String(job.pay_period).replace(/_/g, " ")}` : "";
  return `${currency}${job.pay_amount}${max}${period}`;
}

export interface DayCount {
  day: string;
  label: string;
  count: number;
}

/** Counts per day for the last N days, oldest first, zeros included. */
export function lastDaysSeries(
  rows: AdminRow[],
  dateField: string,
  days = 14,
  now = new Date(),
): DayCount[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const buckets = new Map<string, number>();
  for (let i = 0; i < days; i += 1) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    buckets.set(d.toDateString(), 0);
  }
  for (const row of rows) {
    const raw = row[dateField];
    if (!raw) continue;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime()) || d < start) continue;
    const key = d.toDateString();
    if (buckets.has(key)) buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }
  return [...buckets.entries()].map(([day, count]) => ({
    day,
    label: new Date(day).toLocaleDateString("en-GB", {
      day: "numeric", month: "short",
    }),
    count,
  }));
}

export interface ActivityItem {
  id: string;
  at: string;
  text: string;
  tab: AdminTab;
}

export type AdminTab =
  | "overview" | "users" | "reports" | "support" | "jobs" | "applications" | "admins";

/** One recent-activity feed from every list the dashboard loads. */
export function buildActivity(input: {
  users: AdminUser[];
  jobs: AdminRow[];
  apps: AdminRow[];
  reports: AdminRow[];
  support: AdminRow[];
  userName: (userId: string | null | undefined) => string;
  jobTitle: (postId: string | null | undefined) => string;
  limit?: number;
}): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const u of input.users) {
    if (u.created_at) {
      items.push({
        id: `user-${u.id}`, at: u.created_at, tab: "users",
        text: `${u.displayName} joined as ${u.typeLabel.toLowerCase()}`,
      });
    }
  }
  for (const j of input.jobs) {
    if (j.created_at) {
      items.push({
        id: `job-${j.id}`, at: j.created_at, tab: "jobs",
        text: `${input.userName(j.user_id)} posted job ${j.job_title || "Untitled"}`,
      });
    }
  }
  for (const a of input.apps) {
    if (a.created_at) {
      items.push({
        id: `app-${a.id}`, at: a.created_at, tab: "applications",
        text: `${input.userName(a.applicant_id)} applied to ${input.jobTitle(a.post_id)}`,
      });
    }
  }
  for (const r of input.reports) {
    if (r.created_at) {
      items.push({
        id: `report-${r.id}`, at: r.created_at, tab: "reports",
        text: `${input.userName(r.reporter_user_id)} reported ${input.userName(r.reported_user_id)}: ${reportReasonLabel(r.reason).toLowerCase()}`,
      });
    }
  }
  for (const s of input.support) {
    if (s.created_at) {
      items.push({
        id: `support-${s.id}`, at: s.created_at, tab: "support",
        text: `Support message from ${s.email || s.name || "a visitor"}: ${s.subject || "Help"}`,
      });
    }
  }
  return items
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .slice(0, input.limit ?? 15);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "Never";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "Not set";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric",
  });
}

/** CSV with proper quoting, for owner exports. */
export function toCsv(rows: AdminRow[], columns: [string, string][]): string {
  const esc = (v: unknown) => {
    const text = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.map(([, label]) => esc(label)).join(","),
    ...rows.map((row) => columns.map(([key]) => esc(row[key])).join(",")),
  ].join("\n");
}

/** Admins tab count comes from admin_users rows, not legacy profiles.is_admin. */
export function adminTabCount(adminRows: readonly unknown[]): number {
  return adminRows.length;
}

/** Plain video label: intro video and post videos are different things. */
export function userVideoLabel(
  user: AdminRow,
  postVideoUserIds: ReadonlySet<string>,
): string {
  const intro = Boolean(user.intro_video_url);
  const post = Boolean(user.user_id && postVideoUserIds.has(String(user.user_id)));
  if (intro && post) return "Has intro and post video";
  if (intro) return "Has intro video";
  if (post) return "Has post video, no intro video";
  return "No video yet";
}

export function postVideoUserIdsFromRows(
  rows: readonly { user_id?: string | null; video_url?: string | null }[],
): Set<string> {
  const ids = new Set<string>();
  for (const r of rows) if (r.user_id && r.video_url) ids.add(r.user_id);
  return ids;
}
