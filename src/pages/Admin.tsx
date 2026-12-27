import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Layout from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  checkIsAdmin, matchesTicketFilter, plainStatus, setUserBlocked,
  withoutNewColumns, type TicketStatusFilter,
} from "@/lib/admin";
import {
  applicationStatusLabel,
  buildActivity,
  filterAdminUsers,
  formatDate,
  formatDateTime,
  jobStateLabel,
  lastDaysSeries,
  matchesSearch,
  mergeAdminUsers,
  adminTabCount,
  postVideoUserIdsFromRows,
  userVideoLabel,
  payLabel,
  reportReasonLabel,
  toCsv,
  type AdminAuthUser,
  type AdminRow,
  type AdminTab,
  type AdminUser,
  type UserStatusFilter,
  type UserTypeFilter,
} from "@/lib/adminDashboard";
import { kindOrFilter } from "@/lib/feedData";
import {
  ADMIN_PERMISSIONS, ADMIN_ROLES, defaultPermissions, effectivePermissions,
  roleLabel, type AdminPermission, type AdminRole, type PermissionMap,
} from "@/lib/adminRoles";
import { toast } from "sonner";

// CEO dashboard. Button hiding is not security: the database
// checks is_admin() (admin_users UUID allowlist) on every row and
// inside admin_users_overview() / admin_stats()
// (migration 20261226130000). Message content is never loaded
// here, only counts.
type Row = AdminRow;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- admin RPCs not in generated types yet
const db = supabase as any;

type Loaded<T> = { value: T; error: string | null };

async function list(
  table: string,
  cols: string,
  orFilter?: string,
): Promise<Loaded<Row[]>> {
  const query = (c: string) => {
    let q = db.from(table).select(c).order("created_at", { ascending: false }).limit(200);
    if (orFilter) q = q.or(orFilter);
    return q;
  };
  const first = await query(cols);
  if (!first.error) return { value: first.data ?? [], error: null };
  // If a newer column is not live yet, load without it instead of
  // showing an empty list.
  const retry = await query(withoutNewColumns(cols));
  if (!retry.error) return { value: retry.data ?? [], error: null };
  return { value: [], error: `${table} list: ${retry.error.message}` };
}

const TABS: { id: AdminTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "users", label: "Users" },
  { id: "reports", label: "Reports" },
  { id: "support", label: "Support" },
  { id: "jobs", label: "Jobs" },
  { id: "applications", label: "Applications" },
  { id: "admins", label: "Admins & log" },
];

function Badge({ children, tone = "muted" }: { children: React.ReactNode; tone?: string }) {
  const tones: Record<string, string> = {
    muted: "bg-muted text-muted-foreground",
    good: "bg-emerald-100 text-emerald-800",
    warn: "bg-amber-100 text-amber-900",
    bad: "bg-red-100 text-red-800",
    brand: "bg-orange-100 text-orange-900",
  };
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone] ?? tones.muted}`}>
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4 space-y-3">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function BarChart({ title, rows, dateField }: { title: string; rows: Row[]; dateField: string }) {
  const series = lastDaysSeries(rows, dateField, 14);
  const max = Math.max(1, ...series.map((d) => d.count));
  const total = series.reduce((sum, d) => sum + d.count, 0);
  return (
    <div>
      <p className="text-sm font-medium">{title} <span className="text-muted-foreground">({total} in 14 days)</span></p>
      <div className="mt-2 flex h-24 items-end gap-1" role="img" aria-label={`${title}: ${total} in the last 14 days`}>
        {series.map((d) => (
          <div key={d.day} className="flex flex-1 flex-col items-center gap-1" title={`${d.label}: ${d.count}`}>
            <span className="text-[10px] text-muted-foreground">{d.count || ""}</span>
            <div
              className="w-full rounded-t bg-orange-500"
              style={{ height: `${Math.max(4, (d.count / max) * 64)}px` }}
            />
            <span className="hidden text-[9px] text-muted-foreground sm:block">{d.label.split(" ")[0]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Admin() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [stats, setStats] = useState<Record<string, number>>({});
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [jobs, setJobs] = useState<Row[]>([]);
  const [apps, setApps] = useState<Row[]>([]);
  const [reports, setReports] = useState<Row[]>([]);
  const [support, setSupport] = useState<Row[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [userQuery, setUserQuery] = useState("");
  const [userType, setUserType] = useState<UserTypeFilter>("all");
  const [userStatus, setUserStatus] = useState<UserStatusFilter>("all");
  const [reportFilter, setReportFilter] = useState<TicketStatusFilter>("Open");
  const [supportQuery, setSupportQuery] = useState("");
  const [supportFilter, setSupportFilter] = useState<TicketStatusFilter>("Open");
  const [jobQuery, setJobQuery] = useState("");
  const [jobFilter, setJobFilter] = useState("all");
  const [appQuery, setAppQuery] = useState("");
  const [appFilter, setAppFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [replying, setReplying] = useState<string | null>(null);
  const [audit, setAudit] = useState<Row[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notifyText, setNotifyText] = useState<Record<string, string>>({});
  const [myRole, setMyRole] = useState<AdminRole>("owner");
  const [myPerms, setMyPerms] = useState<Record<AdminPermission, boolean>>(
    () => defaultPermissions("owner"));
  const [adminRows, setAdminRows] = useState<Row[]>([]);
  const [postVideoUserIds, setPostVideoUserIds] = useState<Set<string>>(new Set());
  const [roleDraft, setRoleDraft] = useState<Record<string, {
    role: AdminRole; permissions: PermissionMap; expires: string;
  }>>({});
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResults, setLookupResults] = useState<Row[] | null>(null);
  const can = useCallback(
    (perm: AdminPermission) => myPerms[perm] === true, [myPerms]);

  const load = useCallback(async () => {
    const jobsOnly = kindOrFilter("hiring");
    const [profiles, auth, statsRes, jobsRes, appsRes, reportsRes, supportRes, contactRes, auditRes, postVideosRes] =
      await Promise.all([
        (async (): Promise<Loaded<Row[]>> => {
          const rpc = await db.rpc("admin_profiles_overview");
          if (!rpc.error) return { value: rpc.data ?? [], error: null };
          const direct = await list("profiles",
            "id,user_id,full_name,company_name,role,active_mode,location,company_location," +
            "bio,company_description,company_website,company_industry,company_size,languages," +
            "availability,availability_date,resume_url,intro_video_url,avatar_url,company_logo_url," +
            "is_admin,is_suspended,is_verified,is_featured,last_active_at,created_at");
          return direct;
        })(),
        db.rpc("admin_users_overview") as Promise<{ data: AdminAuthUser[] | null; error: { message?: string } | null }>,
        db.rpc("admin_stats") as Promise<{ data: Record<string, number> | null; error: { message?: string } | null }>,
        list("posts",
          "id,user_id,job_title,city,country,category,job_type,work_arrangement,experience_level," +
          "description,salary,pay_amount,pay_amount_max,pay_currency,pay_period,openings," +
          "hidden_from_feed,is_hidden,is_public,is_featured,expires_at,deadline,video_url,created_at", jobsOnly),
        list("job_applications", "id,applicant_id,post_id,status,cover_note,decided_at,created_at"),
        list("user_reports", "id,reporter_user_id,reported_user_id,reason,description,status,created_at"),
        list("support_messages",
          "id,user_id,email,subject,message,attachments,status,admin_notes,replied_at,created_at"),
        list("contact_inquiries",
          "id,name,email,subject,message,status,admin_notes,replied_at,created_at"),
        list("admin_audit_log", "id,admin_user_id,action,target_type,target_id,details,created_at"),
        list("posts", "id,user_id,video_url,post_kind,created_at"),
      ]);
    setUsers(mergeAdminUsers(profiles.value, auth.data ?? []));
    setStats(statsRes.data ?? {});
    setJobs(jobsRes.value);
    setApps(appsRes.value);
    setReports(reportsRes.value);
    setSupport([
      ...supportRes.value.map((m): Row => ({ ...m, kind: "support_messages" })),
      ...contactRes.value.map((m): Row => ({ ...m, kind: "contact_inquiries" })),
    ].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at)));
    setAudit(auditRes.value);
    setPostVideoUserIds(postVideoUserIdsFromRows(postVideosRes.value));
    const mine = await db.rpc("admin_my_permissions");
    if (!mine.error && mine.data) {
      const role = (mine.data.role ?? "admin") as AdminRole;
      setMyRole(role);
      setMyPerms(effectivePermissions(role, mine.data.permissions ?? {}));
    }
    const adminsRes = await db.rpc("admin_list_admins");
    if (!adminsRes.error) setAdminRows(adminsRes.data ?? []);
    setLoadErrors(
      [
        profiles.error, jobsRes.error, appsRes.error, reportsRes.error,
        supportRes.error, contactRes.error, auditRes.error,
        auth.error ? `User emails: ${auth.error.message}` : null,
        statsRes.error ? `Numbers: ${statsRes.error.message}` : null,
      ].filter((e): e is string => Boolean(e)),
    );
  }, []);

  useEffect(() => {
    void (async () => {
      // Server-side is_admin() RPC (admin_users UUID allowlist), never
      // an email claim. Fails closed: any error means not allowed.
      const { isAdmin, error } = await checkIsAdmin(db);
      if (error) setLoadErrors([`Admin check: ${error}`]);
      setAllowed(isAdmin);
      if (isAdmin) await load();
    })();
  }, [load]);

  const userById = useMemo(
    () => new Map(users.map((u) => [u.user_id, u])),
    [users],
  );
  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const userName = useCallback(
    (id: string | null | undefined) =>
      (id && userById.get(id)?.displayName) || "Unknown user",
    [userById],
  );
  const applicantsPerJob = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of apps) counts.set(a.post_id, (counts.get(a.post_id) ?? 0) + 1);
    return counts;
  }, [apps]);

  const logAction = async (action: string, targetType?: string, targetId?: string) => {
    // Audit is best effort here; admin_set_admin and
    // admin_send_notification log inside the database themselves.
    await db.rpc("admin_log_action", {
      p_action: action, p_target_type: targetType ?? null,
      p_target_id: targetId ?? null, p_details: {},
    });
  };
  const act = async (
    label: string,
    run: () => Promise<{ error: { message?: string } | null }>,
    auditAction?: string,
    targetType?: string,
    targetId?: string,
  ) => {
    const { error } = await run();
    if (error) toast.error(`Could not do it: ${error.message ?? "unknown error"}`);
    else {
      if (auditAction) await logAction(auditAction, targetType, targetId);
      toast.success(label);
      await load();
    }
  };
  const confirmAct = (
    text: string, label: string, run: () => Promise<{ error: { message?: string } | null }>,
    auditAction?: string, targetType?: string, targetId?: string,
  ) => {
    if (window.confirm(text)) void act(label, run, auditAction, targetType, targetId);
  };
  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  const exportCsv = (name: string, rows: Row[], columns: [string, string][]) => {
    if (!can("export_data")) { toast.error("Your role cannot export data."); return; }
    const blob = new Blob([toCsv(rows, columns)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reelcruiter-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    void logAction("export_csv", name, String(rows.length));
  };
  const bulk = async (
    label: string,
    ids: string[],
    runOne: (id: string) => Promise<{ error: { message?: string } | null }>,
    auditAction: string,
  ) => {
    let failed = 0;
    for (const id of ids) {
      const { error } = await runOne(id);
      if (error) failed += 1;
    }
    await logAction(auditAction, "bulk", `${ids.length - failed}/${ids.length}`);
    setSelected(new Set());
    toast[failed ? "error" : "success"](
      failed ? `${label}: ${ids.length - failed} done, ${failed} failed` : `${label}: ${ids.length} done`,
    );
    await load();
  };
  const deleteUser = (u: AdminUser) => {
    const typed = window.prompt(
      `Delete ${u.displayName} (${u.email ?? "no email"}) for good? Type DELETE`,
    );
    if (typed === "DELETE") {
      void act("User deleted", () => db.rpc("admin_delete_user", { target_user_id: u.user_id }), "user_deleted", "user", u.user_id);
    }
  };
  const blockButton = (u: AdminUser) =>
    !can("users_block") && !can("reports_manage") ? null : (
    <Button size="sm" variant="outline" onClick={() => confirmAct(
      u.is_suspended
        ? `Unblock ${u.displayName}? They will be visible again and can post, apply and message.`
        : `Block ${u.displayName}? Blocked users are hidden and cannot post, apply or message.`,
      u.is_suspended ? "User unblocked" : "User blocked",
      () => setUserBlocked(db, u.user_id, !u.is_suspended),
      u.is_suspended ? "user_unblocked" : "user_blocked", "user", u.user_id)}>
      {u.is_suspended ? "Unblock" : "Block"}
    </Button>
  );

  const sendReply = async (m: Row) => {
    const message = (replyText[m.id] ?? "").trim();
    if (!message) { toast.error("Write a reply first."); return; }
    setReplying(m.id);
    const { data, error } = await supabase.functions.invoke("submit-support", {
      body: { action: "admin_reply", kind: m.kind, id: m.id, message },
    });
    setReplying(null);
    if (error || (data as { error?: string } | null)?.error) {
      toast.error(`Reply not sent: ${(data as { error?: string } | null)?.error ?? error?.message ?? "unknown error"}`);
      return;
    }
    toast.success(`Reply sent to ${m.email}`);
    setReplyText((prev) => ({ ...prev, [m.id]: "" }));
    await load();
  };

  if (allowed === null) return <Layout><p className="p-4">Loading your dashboard…</p></Layout>;
  if (!allowed) {
    return (
      <Layout>
        <main className="mx-auto max-w-3xl p-4 space-y-2">
          <h1 className="text-2xl font-bold">Admin</h1>
          <p>This page is only for the owner of Reelcruiter.</p>
        </main>
      </Layout>
    );
  }

  const openReports = reports.filter((r) => plainStatus(r.status) === "Open");
  const openSupport = support.filter((m) => plainStatus(m.status) === "Open");
  const unverified = users.filter((u) => !u.emailConfirmed);
  const blocked = users.filter((u) => u.is_suspended);
  const num = (key: string, fallback: number) => stats[key] ?? fallback;
  const activity = buildActivity({
    users, jobs, apps, reports, support, userName,
    jobTitle: (id) => (id && jobById.get(id)?.job_title) || "a job",
  });
  const filteredUsers = filterAdminUsers(users, userQuery, userType, userStatus);
  const filteredReports = reports.filter(
    (r) => matchesTicketFilter(r.status, reportFilter),
  );
  const filteredSupport = support.filter((m) =>
    matchesTicketFilter(m.status, supportFilter) &&
    matchesSearch(m, supportQuery,
      ["subject", "message", "email", "name", "admin_notes"]));
  const filteredJobs = jobs.filter((j) =>
    (jobFilter === "all" || jobStateLabel(j) === jobFilter) &&
    matchesSearch(
      { ...j, owner: userName(j.user_id), ownerEmail: userById.get(j.user_id)?.email },
      jobQuery, ["job_title", "city", "country", "category", "owner", "ownerEmail"],
    ));
  const filteredApps = apps.filter((a) =>
    (appFilter === "all" || applicationStatusLabel(a.status) === appFilter) &&
    matchesSearch(
      {
        ...a,
        applicant: userName(a.applicant_id),
        applicantEmail: userById.get(a.applicant_id)?.email,
        job: jobById.get(a.post_id)?.job_title,
        cover: a.cover_note,
      },
      appQuery, ["applicant", "applicantEmail", "job", "cover"],
    ));

  const statCards: [string, number, string][] = [
    ["Users", num("users_total", users.length),
      `${num("users_seekers", 0)} job seekers · ${num("users_employers", 0)} employers`],
    ["New users, 7 days", num("users_new_7d", 0),
      `${num("users_new_30d", 0)} in 30 days`],
    ["Live jobs", num("jobs_live", jobs.filter((j) => jobStateLabel(j) === "Live").length),
      `${num("jobs_total", jobs.length)} jobs posted in total`],
    ["Applications", num("applications_total", apps.length),
      `${num("applications_new_7d", 0)} in 7 days · ${num("applications_shortlisted", 0)} shortlisted`],
    ["Messages", num("messages_total", 0),
      `${num("conversations_total", 0)} conversations`],
    ["Profiles with CV", num("users_with_cv", users.filter((u) => u.resume_url).length),
      `${num("users_with_video", users.filter((u) => u.intro_video_url).length)} with intro video`],
  ];

  return (
    <Layout>
      <main className="mx-auto max-w-5xl space-y-4 p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">Admin</h1>
            <p className="text-sm text-muted-foreground">
              Run Reelcruiter from here: users, reports, support, jobs and applications.
              {" "}Your role: {roleLabel(myRole)}.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void load()}>Refresh</Button>
        </div>

        {loadErrors.length > 0 && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm space-y-1">
            <p className="font-semibold">Some admin data could not load. Numbers below may be wrong.</p>
            {loadErrors.map((e) => <p key={e}>{e}</p>)}
            <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        )}

        <nav className="flex flex-wrap gap-2" aria-label="Admin sections">
          {TABS.filter((t) =>
            t.id === "overview" ? can("stats_view") || can("support_manage")
            : t.id === "users" ? can("users_view")
            : t.id === "reports" ? can("reports_manage")
            : t.id === "support" ? can("support_manage")
            : t.id === "jobs" ? can("jobs_manage") || can("stats_view")
            : t.id === "applications" ? can("applications_view")
            : can("admins_manage"),
          ).map((t) => {
            const count =
              t.id === "users" ? users.length
              : t.id === "reports" ? openReports.length
              : t.id === "support" ? openSupport.length
              : t.id === "jobs" ? jobs.length
              : t.id === "applications" ? apps.length
              : t.id === "admins" ? adminTabCount(adminRows)
              : null;
            return (
              <Button
                key={t.id} size="sm"
                variant={tab === t.id ? "default" : "outline"}
                onClick={() => setTab(t.id)}
              >
                {t.label}{count !== null ? ` (${count})` : ""}
              </Button>
            );
          })}
        </nav>

        {tab === "overview" && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {statCards.map(([label, value, sub]) => (
                <div key={label} className="rounded-xl border bg-card p-3">
                  <div className="text-2xl font-bold">{value}</div>
                  <div className="text-sm font-medium">{label}</div>
                  <div className="text-xs text-muted-foreground">{sub}</div>
                </div>
              ))}
            </div>

            <Section title="Needs attention">
              <div className="flex flex-wrap gap-2 text-sm">
                <Button size="sm" variant={openReports.length ? "default" : "outline"}
                  onClick={() => setTab("reports")}>
                  {openReports.length} open reports
                </Button>
                <Button size="sm" variant={openSupport.length ? "default" : "outline"}
                  onClick={() => setTab("support")}>
                  {openSupport.length} open support messages
                </Button>
                <Button size="sm" variant="outline" onClick={() => {
                  setUserStatus("unverified"); setTab("users");
                }}>
                  {unverified.length} email not confirmed
                </Button>
                <Button size="sm" variant="outline" onClick={() => {
                  setUserStatus("blocked"); setTab("users");
                }}>
                  {blocked.length} blocked users
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Email confirmed: {num("users_email_confirmed", users.filter((u) => u.emailConfirmed).length)}.
                Blocked users are hidden and cannot post, apply or message.
              </p>
            </Section>

            <Section title="Growth, last 14 days">
              <div className="grid gap-6 sm:grid-cols-3">
                <BarChart title="New users" rows={users} dateField="created_at" />
                <BarChart title="Jobs posted" rows={jobs} dateField="created_at" />
                <BarChart title="Applications" rows={apps} dateField="created_at" />
              </div>
            </Section>

            <Section title="Recent activity">
              {activity.length === 0
                ? <p className="text-sm text-muted-foreground">No activity yet. New users, jobs, applications, reports and support messages will appear here.</p>
                : activity.map((item) => (
                  <button key={item.id} type="button"
                    className="flex w-full flex-wrap justify-between gap-2 border-t pt-2 text-left text-sm"
                    onClick={() => setTab(item.tab)}>
                    <span>{item.text}</span>
                    <span className="text-muted-foreground">{formatDateTime(item.at)}</span>
                  </button>
                ))}
            </Section>
          </>
        )}

        {tab === "users" && (
          <Section title={`Users (${filteredUsers.length} of ${users.length})`}>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-52 flex-1" placeholder="Search name, email or place"
                value={userQuery} onChange={(e) => setUserQuery(e.target.value)} />
              <select aria-label="User type" className="rounded-md border bg-background px-2 text-sm"
                value={userType} onChange={(e) => setUserType(e.target.value as UserTypeFilter)}>
                <option value="all">All types</option>
                <option value="job_seeker">Job seekers</option>
                <option value="employer">Employers</option>
              </select>
              <select aria-label="User status" className="rounded-md border bg-background px-2 text-sm"
                value={userStatus} onChange={(e) => setUserStatus(e.target.value as UserStatusFilter)}>
                <option value="all">All statuses</option>
                <option value="verified">Email confirmed</option>
                <option value="unverified">Email not confirmed</option>
                <option value="blocked">Blocked</option>
              </select>
              <Button size="sm" variant="outline" onClick={() => exportCsv("users", filteredUsers, [
                ["displayName", "Name"], ["email", "Email"], ["typeLabel", "Type"],
                ["location", "Location"], ["emailConfirmed", "Email confirmed"],
                ["is_suspended", "Blocked"], ["is_verified", "Verified"],
                ["is_featured", "Featured"], ["created_at", "Joined"],
                ["lastSignInAt", "Last sign in"],
              ])}>Export CSV</Button>
            </div>
            {selected.size > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2 text-sm">
                <span>{selected.size} selected</span>
                <Button size="sm" variant="outline" onClick={() => void bulk(
                  "Blocked", [...selected],
                  (id) => setUserBlocked(db, id, true), "bulk_users_blocked")}>Block</Button>
                <Button size="sm" variant="outline" onClick={() => void bulk(
                  "Unblocked", [...selected],
                  (id) => setUserBlocked(db, id, false), "bulk_users_unblocked")}>Unblock</Button>
                <Button size="sm" variant="outline" onClick={() => void bulk(
                  "Verified", [...selected],
                  (id) => db.from("profiles").update({ is_verified: true }).eq("user_id", id),
                  "bulk_users_verified")}>Verify</Button>
                <Button size="sm" variant="outline" onClick={() => void bulk(
                  "Featured", [...selected],
                  (id) => db.from("profiles").update({ is_featured: true }).eq("user_id", id),
                  "bulk_users_featured")}>Feature</Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
              </div>
            )}
            {filteredUsers.length === 0
              ? <p className="text-sm text-muted-foreground">No users match this search.</p>
              : filteredUsers.map((u) => (
                <div key={u.id} className="border-t pt-3 text-sm space-y-2">
                  <div className="flex flex-wrap items-start gap-2">
                    <input type="checkbox" aria-label={`Select ${u.displayName}`}
                      className="mt-1" checked={selected.has(u.user_id)}
                      onChange={() => toggleSelected(u.user_id)} />
                    <div className="min-w-52 flex-1">
                      <b>{u.displayName}</b>{" "}
                      <Badge tone="brand">{u.typeLabel}</Badge>{" "}
                      {u.emailConfirmed
                        ? <Badge tone="good">Email confirmed</Badge>
                        : <Badge tone="warn">Email not confirmed</Badge>}{" "}
                      {u.is_verified ? <Badge tone="good">Verified</Badge> : null}{" "}
                      {u.is_featured ? <Badge tone="brand">Featured</Badge> : null}{" "}
                      {u.is_admin ? <Badge>Admin</Badge> : null}{" "}
                      {u.is_suspended ? <Badge tone="bad">Blocked</Badge> : null}
                      <div className="text-muted-foreground">
                        {u.email ?? "Email unknown"}
                        {u.location || u.company_location
                          ? ` · ${u.location || u.company_location}` : ""}
                      </div>
                      <div className="text-muted-foreground">
                        Joined {formatDate(u.created_at)} · Last sign in {formatDateTime(u.lastSignInAt)}
                        {u.resume_url ? " · Has CV" : " · No CV"}
                        {` · ${userVideoLabel(u, postVideoUserIds)}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-6">
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`/user/${u.user_id}`}>View profile</Link>
                    </Button>
                    <Button size="sm" variant="ghost"
                      onClick={() => setOpenId(openId === u.id ? null : u.id)}>
                      {openId === u.id ? "Hide details" : "Details"}
                    </Button>
                    {blockButton(u)}
                    <Button size="sm" variant="outline" onClick={() => void act(
                      u.is_verified ? "Verified badge removed" : "User verified",
                      () => db.from("profiles").update({ is_verified: !u.is_verified }).eq("user_id", u.user_id),
                      u.is_verified ? "user_unverified" : "user_verified", "user", u.user_id)}>
                      {u.is_verified ? "Unverify" : "Verify"}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void act(
                      u.is_featured ? "Featured removed" : "User featured",
                      () => db.from("profiles").update({ is_featured: !u.is_featured }).eq("user_id", u.user_id),
                      u.is_featured ? "user_unfeatured" : "user_featured", "user", u.user_id)}>
                      {u.is_featured ? "Unfeature" : "Feature"}
                    </Button>
                    {can("users_delete") && <Button size="sm" variant="destructive" onClick={() => deleteUser(u)}>Delete</Button>}
                  </div>
                  {openId === u.id && (
                    <div className="ml-6 space-y-2 rounded-lg bg-muted/50 p-3">
                      {u.bio ? <p><b>About:</b> {u.bio}</p> : null}
                      {u.company_description ? <p><b>Company:</b> {u.company_description}</p> : null}
                      {u.company_website ? <p><b>Website:</b> {u.company_website}</p> : null}
                      {u.company_industry ? <p><b>Industry:</b> {u.company_industry}</p> : null}
                      {u.company_size ? <p><b>Company size:</b> {u.company_size}</p> : null}
                      {Array.isArray(u.languages) && u.languages.length
                        ? <p><b>Languages:</b> {u.languages.join(", ")}</p> : null}
                      {u.availability ? <p><b>Availability:</b> {String(u.availability).replace(/_/g, " ")}</p> : null}
                      <p><b>Last active:</b> {formatDateTime(u.last_active_at)}</p>
                      <p className="text-muted-foreground">User ID: {u.user_id}</p>
                      <div className="flex flex-wrap gap-2">
                        <Input className="min-w-52 flex-1"
                          placeholder={`Send a notification to ${u.displayName}`}
                          value={notifyText[u.user_id] ?? ""}
                          onChange={(e) => setNotifyText((prev) => ({
                            ...prev, [u.user_id]: e.target.value,
                          }))} />
                        <Button size="sm" onClick={() => void act(
                          "Notification sent",
                          () => db.rpc("admin_send_notification", {
                            p_recipient_id: u.user_id,
                            p_message: (notifyText[u.user_id] ?? "").trim(),
                          }))}>
                          Send notification
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        This appears in their Alerts and by push. No email is sent.
                      </p>
                    </div>
                  )}
                </div>
              ))}
          </Section>
        )}

        {tab === "reports" && (
          <Section title={`Reports (${filteredReports.length} shown, ${openReports.length} open)`}>
            <div className="flex flex-wrap gap-2">
              <select aria-label="Report status" className="rounded-md border bg-background px-2 text-sm"
                value={reportFilter} onChange={(e) => setReportFilter(e.target.value as TicketStatusFilter)}>
                <option value="Open">Open only</option>
                <option value="Done">Done only</option>
                <option value="all">All reports</option>
              </select>
              <Button size="sm" variant="outline" onClick={() => exportCsv("reports",
                filteredReports.map((r) => ({
                  ...r,
                  reporter: userName(r.reporter_user_id),
                  reporterEmail: userById.get(r.reporter_user_id)?.email,
                  reported: userName(r.reported_user_id),
                  reportedEmail: userById.get(r.reported_user_id)?.email,
                  reasonLabel: reportReasonLabel(r.reason),
                })), [
                  ["created_at", "Date"], ["reporter", "Reporter"],
                  ["reporterEmail", "Reporter email"], ["reported", "Reported user"],
                  ["reportedEmail", "Reported email"], ["reasonLabel", "Reason"],
                  ["description", "Details"], ["status", "Status"],
                ])}>Export CSV</Button>
              {selected.size > 0 && (
                <Button size="sm" onClick={() => void bulk(
                  "Reports marked done", [...selected],
                  (id) => db.from("user_reports").update({ status: "done" }).eq("id", id),
                  "bulk_reports_done")}>
                  Mark {selected.size} done
                </Button>
              )}
            </div>
            {filteredReports.length === 0
              ? <p className="text-sm text-muted-foreground">No reports here. When a user reports someone, it will appear here with who reported whom and why.</p>
              : filteredReports.map((r) => {
                const reporter = userById.get(r.reporter_user_id);
                const reported = userById.get(r.reported_user_id);
                return (
                  <div key={r.id} className="border-t pt-3 text-sm space-y-2">
                    <div className="flex flex-wrap items-start gap-2">
                      <input type="checkbox" aria-label="Select report" className="mt-1"
                        checked={selected.has(r.id)} onChange={() => toggleSelected(r.id)} />
                      <div className="flex-1">
                        <b>{reportReasonLabel(r.reason)}</b>{" "}
                        <Badge tone={plainStatus(r.status) === "Open" ? "warn" : "good"}>
                          {plainStatus(r.status)}
                        </Badge>
                        <div className="text-muted-foreground">{formatDateTime(r.created_at)}</div>
                        <div>
                          <b>Reporter:</b> {reporter?.displayName ?? "Unknown user"}
                          {reporter?.email ? ` (${reporter.email})` : ""}
                        </div>
                        <div>
                          <b>Reported user:</b> {reported?.displayName ?? "Unknown user"}
                          {reported?.email ? ` (${reported.email})` : ""}
                          {reported?.is_suspended ? " · Already blocked" : ""}
                        </div>
                        {r.description
                          ? <p className="mt-1 rounded-lg bg-muted/50 p-2">{r.description}</p>
                          : <p className="text-muted-foreground">No extra details were given.</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-6">
                      {reported && (
                        <>
                          <Button size="sm" variant="outline" asChild>
                            <Link to={`/user/${reported.user_id}`}>View reported profile</Link>
                          </Button>
                          {blockButton(reported)}
                          {can("users_delete") && <Button size="sm" variant="destructive"
                            onClick={() => deleteUser(reported)}>Delete reported user</Button>}
                        </>
                      )}
                      {reporter && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link to={`/user/${reporter.user_id}`}>View reporter</Link>
                        </Button>
                      )}
                      {plainStatus(r.status) === "Open" ? (
                        <Button size="sm" onClick={() => void act(
                          "Report marked done",
                          () => db.from("user_reports").update({ status: "done" }).eq("id", r.id),
                          "report_done", "report", r.id)}>
                          Mark done
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => void act(
                          "Report reopened",
                          () => db.from("user_reports").update({ status: "open" }).eq("id", r.id),
                          "report_reopened", "report", r.id)}>
                          Reopen
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
          </Section>
        )}

        {tab === "support" && (
          <Section title={`Support (${filteredSupport.length} shown, ${openSupport.length} open)`}>
            <div className="rounded-lg bg-muted/50 p-3 space-y-2">
              <p className="text-sm font-medium">Check a user</p>
              <p className="text-xs text-muted-foreground">
                Search by name or email to check if someone is on Reelcruiter.
                This never shows their email, CV or contact details.
              </p>
              <div className="flex flex-wrap gap-2">
                <Input className="min-w-52 flex-1" placeholder="Name or email"
                  value={lookupQuery} onChange={(e) => setLookupQuery(e.target.value)} />
                <Button size="sm" onClick={async () => {
                  const { data, error } = await db.rpc("admin_support_lookup", {
                    p_query: lookupQuery.trim(),
                  });
                  if (error) toast.error(`Lookup failed: ${error.message}`);
                  else setLookupResults(data ?? []);
                }}>Check</Button>
              </div>
              {lookupResults !== null && (
                lookupResults.length === 0
                  ? <p className="text-sm">No user found with that name or email.</p>
                  : lookupResults.map((r) => (
                    <p key={r.user_id} className="text-sm">
                      <b>{r.display_name}</b> · {r.account_type} ·{" "}
                      {r.email_confirmed ? "Email confirmed" : "Email not confirmed"}
                      {r.blocked ? " · Blocked" : ""} · Joined {formatDate(r.joined_at)}
                    </p>
                  ))
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-52 flex-1" placeholder="Search subject, message or email"
                value={supportQuery} onChange={(e) => setSupportQuery(e.target.value)} />
              <select aria-label="Support status" className="rounded-md border bg-background px-2 text-sm"
                value={supportFilter} onChange={(e) => setSupportFilter(e.target.value as TicketStatusFilter)}>
                <option value="Open">Open only</option>
                <option value="Done">Done only</option>
                <option value="all">All messages</option>
              </select>
              <Button size="sm" variant="outline" onClick={() => exportCsv("support", filteredSupport, [
                ["created_at", "Date"], ["name", "Name"], ["email", "Email"],
                ["subject", "Subject"], ["message", "Message"], ["status", "Status"],
                ["admin_notes", "Reply"], ["replied_at", "Replied at"],
              ])}>Export CSV</Button>
            </div>
            {filteredSupport.length === 0
              ? <p className="text-sm text-muted-foreground">No support messages here. Help messages from users and contact form messages will appear here.</p>
              : filteredSupport.map((m) => {
                const sender = m.user_id ? userById.get(m.user_id) : undefined;
                const attachments = Array.isArray(m.attachments) ? m.attachments : [];
                return (
                  <div key={m.kind + m.id} className="border-t pt-3 text-sm space-y-2">
                    <div>
                      <b>{m.subject || "Help"}</b>{" "}
                      <Badge tone={plainStatus(m.status) === "Open" ? "warn" : "good"}>
                        {plainStatus(m.status)}
                      </Badge>{" "}
                      <Badge>{m.kind === "support_messages" ? "In-app support" : "Contact form"}</Badge>
                      <div className="text-muted-foreground">
                        {m.name ? `${m.name} · ` : ""}{m.email} · {formatDateTime(m.created_at)}
                        {sender ? ` · ${sender.typeLabel}` : ""}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/50 p-2">{m.message}</p>
                      {attachments.length > 0 && (
                        <p className="text-muted-foreground">
                          Attachments: {attachments.map((a: Row) => a.name || "file").join(", ")}
                        </p>
                      )}
                      {m.admin_notes ? (
                        <div className="mt-1 rounded-lg bg-emerald-50 p-2 dark:bg-emerald-950/40">
                          <p className="font-medium">
                            Your reply{m.replied_at
                              ? ` · ${formatDateTime(m.replied_at)}` : ""}
                          </p>
                          <p className="whitespace-pre-wrap">{m.admin_notes}</p>
                        </div>
                      ) : m.replied_at ? (
                        <p className="text-muted-foreground">
                          Replied {formatDateTime(m.replied_at)}. The reply
                          text was not saved for older replies.
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Input className="min-w-52 flex-1"
                        placeholder={`Reply to ${m.email}`}
                        value={replyText[m.id] ?? ""}
                        onChange={(e) => setReplyText((prev) => ({ ...prev, [m.id]: e.target.value }))} />
                      <Button size="sm" disabled={replying === m.id}
                        onClick={() => void sendReply(m)}>
                        {replying === m.id ? "Sending…" : "Send reply"}
                      </Button>
                      {sender && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to={`/user/${sender.user_id}`}>View profile</Link>
                        </Button>
                      )}
                      {plainStatus(m.status) === "Open" ? (
                        <Button size="sm" variant="outline" onClick={() => void act(
                          "Marked done",
                          () => db.from(m.kind).update({ status: "done" }).eq("id", m.id),
                          "support_done", m.kind, m.id)}>
                          Mark done
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => void act(
                          "Reopened",
                          () => db.from(m.kind).update({ status: "open" }).eq("id", m.id),
                          "support_reopened", m.kind, m.id)}>
                          Reopen
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Send reply emails the person from Reelcruiter support and marks this done.
                    </p>
                  </div>
                );
              })}
          </Section>
        )}

        {tab === "jobs" && (
          <Section title={`Jobs (${filteredJobs.length} of ${jobs.length})`}>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-52 flex-1" placeholder="Search job, company, city or email"
                value={jobQuery} onChange={(e) => setJobQuery(e.target.value)} />
              <select aria-label="Job status" className="rounded-md border bg-background px-2 text-sm"
                value={jobFilter} onChange={(e) => setJobFilter(e.target.value)}>
                <option value="all">All jobs</option>
                <option value="Live">Live</option>
                <option value="Hidden">Hidden</option>
                <option value="Expired">Expired</option>
                <option value="Not public">Not public</option>
              </select>
              <Button size="sm" variant="outline" onClick={() => exportCsv("jobs",
                filteredJobs.map((j) => ({
                  ...j, owner: userName(j.user_id),
                  ownerEmail: userById.get(j.user_id)?.email,
                  state: jobStateLabel(j), pay: payLabel(j),
                  applicants: applicantsPerJob.get(j.id) ?? 0,
                })), [
                  ["job_title", "Job"], ["owner", "Employer"], ["ownerEmail", "Employer email"],
                  ["city", "City"], ["country", "Country"], ["pay", "Pay"],
                  ["state", "Status"], ["applicants", "Applicants"], ["created_at", "Posted"],
                ])}>Export CSV</Button>
              {selected.size > 0 && (
                <>
                  <Button size="sm" variant="outline" onClick={() => void bulk(
                    "Jobs hidden", [...selected],
                    (id) => db.from("posts").update({ hidden_from_feed: true, is_public: false }).eq("id", id),
                    "bulk_jobs_hidden")}>Hide {selected.size}</Button>
                  <Button size="sm" variant="outline" onClick={() => void bulk(
                    "Jobs featured", [...selected],
                    (id) => db.from("posts").update({ is_featured: true }).eq("id", id),
                    "bulk_jobs_featured")}>Feature {selected.size}</Button>
                </>
              )}
            </div>
            {filteredJobs.length === 0
              ? <p className="text-sm text-muted-foreground">No jobs match this search.</p>
              : filteredJobs.map((j) => {
                const owner = userById.get(j.user_id);
                const state = jobStateLabel(j);
                return (
                  <div key={j.id} className="border-t pt-3 text-sm space-y-2">
                    <div className="flex flex-wrap items-start gap-2">
                      <input type="checkbox" aria-label={`Select ${j.job_title}`} className="mt-1"
                        checked={selected.has(j.id)} onChange={() => toggleSelected(j.id)} />
                      <div className="flex-1">
                        <b>{j.job_title || "Untitled job"}</b>{" "}
                        <Badge tone={state === "Live" ? "good" : state === "Hidden" ? "bad" : "warn"}>{state}</Badge>{" "}
                        {j.is_featured ? <Badge tone="brand">Featured</Badge> : null}
                        <div className="text-muted-foreground">
                          {owner?.displayName ?? "Unknown employer"}
                          {owner?.email ? ` (${owner.email})` : ""}
                          {j.city ? ` · ${j.city}` : ""}{j.country ? `, ${j.country}` : ""}
                          {payLabel(j) ? ` · ${payLabel(j)}` : ""}
                        </div>
                        <div className="text-muted-foreground">
                          {[j.category, j.job_type, j.work_arrangement, j.experience_level]
                            .filter(Boolean).join(" · ")}
                          {` · ${applicantsPerJob.get(j.id) ?? 0} applicants`}
                          {` · Posted ${formatDate(j.created_at)}`}
                          {j.expires_at ? ` · Ends ${formatDate(j.expires_at)}` : ""}
                          {j.video_url ? " · Has video" : " · No video"}
                        </div>
                        {j.description && openId === j.id && (
                          <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/50 p-2">{j.description}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pl-6">
                      <Button size="sm" variant="outline" asChild>
                        <Link to={`/post/${j.id}`}>View job</Link>
                      </Button>
                      {owner && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link to={`/user/${owner.user_id}`}>View employer</Link>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost"
                        onClick={() => setOpenId(openId === j.id ? null : j.id)}>
                        {openId === j.id ? "Hide description" : "Description"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => confirmAct(
                        j.hidden_from_feed
                          ? `Show ${j.job_title} again? People will see it.`
                          : `Hide ${j.job_title}? People will not see it.`,
                        j.hidden_from_feed ? "Job shown" : "Job hidden",
                        () => db.from("posts").update({
                          hidden_from_feed: !j.hidden_from_feed,
                          is_public: Boolean(j.hidden_from_feed),
                        }).eq("id", j.id),
                        j.hidden_from_feed ? "job_shown" : "job_hidden", "job", j.id)}>
                        {j.hidden_from_feed ? "Show" : "Hide"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void act(
                        j.is_featured ? "Featured removed" : "Job featured",
                        () => db.from("posts").update({ is_featured: !j.is_featured }).eq("id", j.id),
                        j.is_featured ? "job_unfeatured" : "job_featured", "job", j.id)}>
                        {j.is_featured ? "Unfeature" : "Feature"}
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => {
                        const typed = window.prompt(`Delete job ${j.job_title} for good? Type DELETE`);
                        if (typed === "DELETE") {
                          void act("Job deleted",
                            () => db.from("posts").delete().eq("id", j.id),
                            "job_deleted", "job", j.id);
                        }
                      }}>Delete</Button>
                    </div>
                  </div>
                );
              })}
          </Section>
        )}

        {tab === "applications" && (
          <Section title={`Applications (${filteredApps.length} of ${apps.length})`}>
            <div className="flex flex-wrap gap-2">
              <Input className="min-w-52 flex-1" placeholder="Search applicant, email or job"
                value={appQuery} onChange={(e) => setAppQuery(e.target.value)} />
              <select aria-label="Application status" className="rounded-md border bg-background px-2 text-sm"
                value={appFilter} onChange={(e) => setAppFilter(e.target.value)}>
                <option value="all">All statuses</option>
                {["Applied", "Viewed", "Shortlisted", "Not selected", "Withdrawn", "Hired"]
                  .map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <Button size="sm" variant="outline" onClick={() => exportCsv("applications",
                filteredApps.map((a) => ({
                  ...a,
                  applicant: userName(a.applicant_id),
                  applicantEmail: userById.get(a.applicant_id)?.email,
                  job: jobById.get(a.post_id)?.job_title,
                  employer: userName(jobById.get(a.post_id)?.user_id),
                  statusLabel: applicationStatusLabel(a.status),
                })), [
                  ["created_at", "Applied"], ["applicant", "Applicant"],
                  ["applicantEmail", "Applicant email"], ["job", "Job"],
                  ["employer", "Employer"], ["statusLabel", "Status"],
                  ["cover_note", "Note"],
                ])}>Export CSV</Button>
            </div>
            {filteredApps.length === 0
              ? <p className="text-sm text-muted-foreground">No applications match this search.</p>
              : filteredApps.map((a) => {
                const applicant = userById.get(a.applicant_id);
                const job = jobById.get(a.post_id);
                return (
                  <div key={a.id} className="border-t pt-3 text-sm space-y-2">
                    <div>
                      <b>{applicant?.displayName ?? "Unknown applicant"}</b>
                      {" applied to "}
                      <b>{job?.job_title || "a job"}</b>{" "}
                      <Badge tone={a.status === "shortlisted" ? "good"
                        : a.status === "rejected" || a.status === "withdrawn" ? "bad" : "brand"}>
                        {applicationStatusLabel(a.status)}
                      </Badge>
                      <div className="text-muted-foreground">
                        {applicant?.email ?? "Email unknown"}
                        {job ? ` · Employer ${userName(job.user_id)}` : ""}
                        {` · Applied ${formatDateTime(a.created_at)}`}
                        {a.decided_at ? ` · Decided ${formatDateTime(a.decided_at)}` : ""}
                      </div>
                      {a.cover_note && (
                        <p className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/50 p-2">{a.cover_note}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {applicant && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to={`/user/${applicant.user_id}`}>View applicant</Link>
                        </Button>
                      )}
                      {job && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link to={`/post/${job.id}`}>View job</Link>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
          </Section>
        )}

        {tab === "admins" && (
          <>
            <Section title="Admins, roles and permissions">
              <p className="text-sm text-muted-foreground">
                Owner has full access. Admin has everything except managing admins.
                Moderator handles reports, blocking and hiding jobs.
                Support only handles support messages and cannot block or delete
                users or see private email and CV details unless you grant it.
                Viewer is read only. Custom toggles change one person.
                An expiry date switches their admin access off automatically.
                You cannot remove yourself or the last owner.
              </p>
              {adminRows.map((row) => {
                const u = userById.get(row.user_id);
                const draft = roleDraft[row.user_id] ?? {
                  role: (row.role ?? "admin") as AdminRole,
                  permissions: (row.permissions ?? {}) as PermissionMap,
                  expires: row.access_expires_at
                    ? String(row.access_expires_at).slice(0, 10) : "",
                };
                const effective = effectivePermissions(draft.role, draft.permissions);
                const expired = row.access_expires_at
                  && new Date(row.access_expires_at) <= new Date();
                const setDraft = (patch: Partial<typeof draft>) =>
                  setRoleDraft((prev) => ({
                    ...prev, [row.user_id]: { ...draft, ...patch },
                  }));
                return (
                  <div key={row.user_id} className="border-t pt-3 text-sm space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex-1">
                        <b>{u?.displayName ?? "Admin"}</b> · {u?.email ?? "Email hidden"}{" "}
                        <Badge tone="brand">{roleLabel(row.role)}</Badge>{" "}
                        {expired ? <Badge tone="bad">Access expired</Badge> : null}
                        {row.access_expires_at && !expired
                          ? <Badge tone="warn">Expires {formatDate(row.access_expires_at)}</Badge> : null}
                      </span>
                      {u && (
                        <Button size="sm" variant="outline" asChild>
                          <Link to={`/user/${u.user_id}`}>View profile</Link>
                        </Button>
                      )}
                      <Button size="sm" variant="destructive" onClick={() => confirmAct(
                        `Remove admin access from ${u?.displayName ?? "this admin"}? They keep their normal account.`,
                        "Admin removed",
                        () => db.rpc("admin_set_admin", { p_user_id: row.user_id, p_is_admin: false }))}>
                        Remove admin
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-xs">
                        Role
                        <select aria-label="Admin role"
                          className="mt-1 block rounded-md border bg-background px-2 py-1 text-sm"
                          value={draft.role}
                          onChange={(e) => setDraft({ role: e.target.value as AdminRole })}>
                          {ADMIN_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>{r.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        Access expires (optional)
                        <input type="date" aria-label="Access expiry date"
                          className="mt-1 block rounded-md border bg-background px-2 py-1 text-sm"
                          value={draft.expires}
                          onChange={(e) => setDraft({ expires: e.target.value })} />
                      </label>
                      <Button size="sm" onClick={() => void act(
                        "Admin access saved",
                        () => db.rpc("admin_set_role", {
                          p_user_id: row.user_id,
                          p_role: draft.role,
                          p_permissions: draft.permissions,
                          p_access_expires_at: draft.expires
                            ? new Date(`${draft.expires}T23:59:59`).toISOString() : null,
                        }))}>
                        Save access
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {ADMIN_ROLES.find((r) => r.id === draft.role)?.help}
                    </p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {ADMIN_PERMISSIONS.map(([key, label]) => (
                        <label key={key} className="flex items-center gap-2 text-sm">
                          <input type="checkbox"
                            checked={effective[key]}
                            disabled={draft.role === "owner"}
                            onChange={(e) => setDraft({
                              permissions: { ...draft.permissions, [key]: e.target.checked },
                            })} />
                          {label}
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="border-t pt-3 space-y-2">
                <p className="text-sm font-medium">Make a user admin</p>
                <p className="text-xs text-muted-foreground">
                  New admins start with the Admin role. Change them to Moderator,
                  Support or Viewer above after adding, and set an expiry date if needed.
                </p>
                <div className="flex flex-wrap gap-2">
                  {users.filter((u) => !adminRows.some((r) => r.user_id === u.user_id))
                    .slice(0, 20).map((u) => (
                    <Button key={u.id} size="sm" variant="outline" onClick={() => confirmAct(
                      `Make ${u.displayName} (${u.email ?? "no email"}) an admin?`,
                      "Admin added",
                      () => db.rpc("admin_set_admin", { p_user_id: u.user_id, p_is_admin: true }))}>
                      {u.displayName}
                    </Button>
                  ))}
                </div>
              </div>
            </Section>

            <Section title="Audit log">
              <p className="text-sm text-muted-foreground">
                Every admin action is recorded here: who did it, what they did and when.
              </p>
              <Button size="sm" variant="outline" onClick={() => exportCsv("audit-log",
                audit.map((a) => ({ ...a, admin: userName(a.admin_user_id) })), [
                  ["created_at", "When"], ["admin", "Admin"], ["action", "Action"],
                  ["target_type", "Target type"], ["target_id", "Target"],
                ])}>Export CSV</Button>
              {audit.length === 0
                ? <p className="text-sm text-muted-foreground">No admin actions recorded yet.</p>
                : audit.slice(0, 50).map((a) => (
                  <div key={a.id} className="flex flex-wrap justify-between gap-2 border-t pt-2 text-sm">
                    <span>
                      <b>{userName(a.admin_user_id)}</b>{" "}
                      {String(a.action).replace(/_/g, " ")}
                      {a.target_type ? ` · ${a.target_type}` : ""}
                    </span>
                    <span className="text-muted-foreground">{formatDateTime(a.created_at)}</span>
                  </div>
                ))}
            </Section>
          </>
        )}
      </main>
    </Layout>
  );
}
