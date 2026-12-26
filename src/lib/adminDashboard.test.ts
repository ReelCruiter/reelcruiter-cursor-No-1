import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  applicationStatusLabel,
  buildActivity,
  filterAdminUsers,
  jobStateLabel,
  lastDaysSeries,
  mergeAdminUsers,
  payLabel,
  reportReasonLabel,
} from "./adminDashboard";

const profiles = [
  {
    id: "p1", user_id: "u1", full_name: "Ali khan", role: "job_seeker",
    location: "Zaandam, Netherlands", is_suspended: false,
    created_at: "2026-12-26T07:00:00Z",
  },
  {
    id: "p2", user_id: "u2", full_name: null, company_name: "Reelcruiter",
    role: "employer", location: "Amsterdam", is_suspended: true,
    created_at: "2026-12-25T07:00:00Z",
  },
  {
    id: "p3", user_id: "u3", full_name: "No Auth Row", role: "job_seeker",
    location: null, is_suspended: false, created_at: "2026-12-24T07:00:00Z",
  },
];
const auth = [
  {
    user_id: "u1", email: "ali@example.com",
    email_confirmed_at: null, last_sign_in_at: "2026-12-26T08:00:00Z",
    auth_created_at: "2026-12-26T07:00:00Z",
  },
  {
    user_id: "u2", email: "support@reelcruiter.com",
    email_confirmed_at: "2026-12-25T07:05:00Z",
    last_sign_in_at: null, auth_created_at: "2026-12-25T07:00:00Z",
  },
];

describe("admin dashboard users", () => {
  it("merges email, confirmation and type, keeping profile-only rows", () => {
    const users = mergeAdminUsers(profiles, auth);
    expect(users[0]).toMatchObject({
      email: "ali@example.com", emailConfirmed: false,
      typeLabel: "Job seeker", displayName: "Ali khan",
    });
    expect(users[1]).toMatchObject({
      emailConfirmed: true, typeLabel: "Employer",
      displayName: "Reelcruiter", isEmployer: true,
    });
    expect(users[2].email).toBeNull();
    expect(users[2].displayName).toBe("No Auth Row");
  });

  it("searches name, email and place, and filters type and status", () => {
    const users = mergeAdminUsers(profiles, auth);
    expect(filterAdminUsers(users, "ali@example", "all", "all")).toHaveLength(1);
    expect(filterAdminUsers(users, "zaandam", "all", "all")).toHaveLength(1);
    expect(filterAdminUsers(users, "", "employer", "all")).toHaveLength(1);
    expect(filterAdminUsers(users, "", "all", "unverified")).toHaveLength(2);
    expect(filterAdminUsers(users, "", "all", "verified")).toHaveLength(1);
    expect(filterAdminUsers(users, "", "all", "blocked")).toHaveLength(1);
    expect(filterAdminUsers(users, "ali amsterdam", "all", "all")).toHaveLength(0);
  });
});

describe("admin dashboard labels", () => {
  it("plain status, reason, job state and pay words", () => {
    expect(applicationStatusLabel("new")).toBe("Applied");
    expect(applicationStatusLabel("rejected")).toBe("Not selected");
    expect(reportReasonLabel("inappropriate_content")).toBe("Inappropriate content");
    expect(reportReasonLabel("fake_job_scam")).toBe("Fake job or scam");
    const now = new Date("2026-12-26T12:00:00Z");
    expect(jobStateLabel({ is_public: true, hidden_from_feed: false }, now)).toBe("Live");
    expect(jobStateLabel({ is_public: false, hidden_from_feed: true }, now)).toBe("Hidden");
    expect(jobStateLabel(
      { is_public: true, hidden_from_feed: false, expires_at: "2026-12-01" }, now,
    )).toBe("Expired");
    expect(payLabel({ pay_amount: 15, pay_currency: "EUR", pay_period: "hour" }))
      .toBe("€15 / hour");
    expect(payLabel({ salary: "€2,500 a month" })).toBe("€2,500 a month");
    expect(payLabel({})).toBeNull();
  });
});

describe("admin dashboard numbers and activity", () => {
  it("day series includes zero days and drops old rows", () => {
    const now = new Date("2026-12-26T12:00:00Z");
    const series = lastDaysSeries(
      [
        { created_at: "2026-12-26T09:00:00Z" },
        { created_at: "2026-12-26T10:00:00Z" },
        { created_at: "2026-12-20T10:00:00Z" },
        { created_at: "2026-11-01T10:00:00Z" },
      ],
      "created_at", 14, now,
    );
    expect(series).toHaveLength(14);
    expect(series[13].count).toBe(2);
    expect(series.reduce((sum, d) => sum + d.count, 0)).toBe(3);
  });

  it("activity feed mixes every list, newest first", () => {
    const users = mergeAdminUsers(profiles, auth);
    const activity = buildActivity({
      users,
      jobs: [{ id: "j1", user_id: "u2", job_title: "Barista", created_at: "2026-12-26T09:00:00Z" }],
      apps: [{ id: "a1", applicant_id: "u1", post_id: "j1", created_at: "2026-12-26T10:00:00Z" }],
      reports: [{
        id: "r1", reporter_user_id: "u1", reported_user_id: "u2",
        reason: "inappropriate_content", created_at: "2026-12-26T11:00:00Z",
      }],
      support: [{ id: "s1", email: "a@b.com", subject: "Help", created_at: "2026-12-26T08:00:00Z" }],
      userName: (id) => users.find((u) => u.user_id === id)?.displayName ?? "Someone",
      jobTitle: () => "Barista",
    });
    expect(activity[0].text).toContain("reported Reelcruiter");
    expect(activity[1].text).toBe("Ali khan applied to Barista");
    expect(activity.map((a) => a.tab)).toContain("support");
  });
});

describe("admin dashboard wiring guards", () => {
  it("page has tabs, search, filters, reply and profile links", () => {
    const src = readFileSync("src/pages/Admin.tsx", "utf8");
    for (const text of [
      "Overview", "Search name, email or place", "Email not confirmed",
      "View profile", "Send reply", "Recent activity", "Needs attention",
      "admin_users_overview", "admin_stats", "admin_reply",
      "Access expires", "Check a user", "Export CSV",
    ]) {
      expect(src).toContain(text);
    }
    expect(src).not.toContain("Nothing here yet.");
  });

  it("migration is admin-only and never exposes message content", () => {
    const sql = readFileSync(
      "supabase/migrations/20261226130000_admin_dashboard_v2.sql", "utf8",
    );
    expect(sql).toContain("admin_users_overview");
    expect(sql).toContain("admin_stats");
    expect(sql).toContain("admin_has_permission");
    expect(sql).not.toContain("messages.content");
    expect(sql).not.toMatch(/SELECT[^;]*\bcontent\b[^;]*FROM public\.messages/i);
  });

  it("migration drops public_profiles before recreating it", () => {
    // CREATE OR REPLACE VIEW cannot rename/reorder live columns
    // (42P16 live 2026-12-26), so the view is dropped first and
    // its grants restored after recreation.
    const sql = readFileSync(
      "supabase/migrations/20261226130000_admin_dashboard_v2.sql", "utf8",
    );
    const drop = sql.indexOf("DROP VIEW IF EXISTS public.public_profiles;");
    const create = sql.indexOf("CREATE VIEW public.public_profiles");
    const grant = sql.indexOf(
      "GRANT SELECT ON public.public_profiles TO anon, authenticated;",
    );
    expect(drop).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(drop);
    expect(grant).toBeGreaterThan(create);
    expect(sql).not.toContain("CREATE OR REPLACE VIEW public.public_profiles");
    expect(sql).not.toMatch(/DROP VIEW[^;]*CASCADE/i);
  });

  it("migration drops stray admin functions before recreating them", () => {
    // A wrong hand-entered version created admin_* functions with
    // different return types live (42P13 on admin_list_admins,
    // 2026-12-26), so every admin_* function is dropped, whatever
    // its signature, before the first recreation. is_admin() is
    // not an admin_* name and must survive for user policies.
    const sql = readFileSync(
      "supabase/migrations/20261226130000_admin_dashboard_v2.sql", "utf8",
    );
    const drop = sql.indexOf("DROP FUNCTION IF EXISTS %s CASCADE");
    const firstCreate = sql.indexOf(
      "CREATE OR REPLACE FUNCTION public.admin_users_overview()",
    );
    expect(sql).toContain("p.proname LIKE 'admin\\_%'");
    expect(drop).toBeGreaterThan(-1);
    expect(firstCreate).toBeGreaterThan(drop);
    expect(sql).not.toContain("DROP FUNCTION IF EXISTS public.is_admin");
    for (const name of [
      "admin_users_overview", "admin_stats", "admin_log_action",
      "admin_set_admin", "admin_send_notification",
      "admin_default_permissions", "admin_has_permission",
      "admin_my_permissions", "admin_list_admins", "admin_set_role",
      "admin_set_user_blocked", "admin_delete_user",
      "admin_support_lookup", "admin_profiles_overview",
    ]) {
      expect(sql).toContain(`CREATE OR REPLACE FUNCTION public.${name}(`);
    }
  });

  it("stray cleanup drops only the wrong admin objects", () => {
    const sql = readFileSync(
      "supabase/migrations/20261226140000_admin_stray_cleanup.sql", "utf8",
    );
    expect(sql).toContain("DROP TABLE IF EXISTS public.admin_audit_logs;");
    for (const col of ["id", "email", "is_active", "last_seen_at", "updated_at"]) {
      expect(sql).toContain(`DROP COLUMN IF EXISTS ${col}`);
    }
    // Real objects and columns must survive.
    expect(sql).not.toContain("DROP TABLE IF EXISTS public.admin_audit_log;");
    for (const col of ["user_id", "created_at", "role", "permissions",
      "access_expires_at"]) {
      expect(sql).not.toContain(`DROP COLUMN IF EXISTS ${col}`);
    }
    expect(sql).not.toMatch(/CASCADE/i);
  });

  it("support reply checks admin in the edge function", () => {
    const fn = readFileSync("supabase/functions/submit-support/index.ts", "utf8");
    expect(fn).toContain("admin_reply");
    expect(fn).toContain("admin_has_permission");
  });

  it("support filter starts on Open and reply text shows in the ticket", () => {
    const src = readFileSync("src/pages/Admin.tsx", "utf8");
    expect(src).toContain('useState<TicketStatusFilter>("Open")');
    expect(src).not.toContain('useState("open")');
    expect(src).toContain("matchesTicketFilter(m.status, supportFilter)");
    expect(src).toContain("Your reply");
    expect(src).toContain("{m.admin_notes}");
    const fn = readFileSync("supabase/functions/submit-support/index.ts", "utf8");
    expect(fn).toContain("admin_notes: savedReply");
  });
});
