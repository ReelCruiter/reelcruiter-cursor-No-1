import { useCallback, useEffect, useState } from "react";
import Layout from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { checkIsAdmin, plainStatus, setUserBlocked, withoutNewColumns } from "@/lib/admin";
import { kindOrFilter } from "@/lib/feedData";
import { toast } from "sonner";

// CEO dashboard. Button hiding is not security: the database
// checks is_admin() (migration 20261226050000) on every row.
type Row = Record<string, any>;
const db = supabase as any;

type Loaded<T> = { value: T; error: string | null };

async function count(table: string, orFilter?: string): Promise<Loaded<number>> {
  let query = db.from(table).select("id", { count: "exact", head: true });
  if (orFilter) query = query.or(orFilter);
  const { count: c, error } = await query;
  // A failed count must not read as a real zero.
  return { value: c ?? 0, error: error ? `${table} count: ${error.message}` : null };
}
async function list(
  table: string,
  cols: string,
  orFilter?: string,
): Promise<Loaded<Row[]>> {
  const query = (c: string) => {
    let q = db.from(table).select(c).order("created_at", { ascending: false }).limit(50);
    if (orFilter) q = q.or(orFilter);
    return q;
  };
  const first = await query(cols);
  if (!first.error) return { value: first.data ?? [], error: null };
  // Live tables are posts / job_applications / support_messages /
  // user_reports / contact_inquiries / profiles. If a column from
  // the admin migration is not live yet, load without it instead
  // of showing an empty list.
  const retry = await query(withoutNewColumns(cols));
  if (!retry.error) return { value: retry.data ?? [], error: null };
  return { value: [], error: `${table} list: ${retry.error.message}` };
}

export default function Admin() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [numbers, setNumbers] = useState<Record<string, number>>({});
  const [users, setUsers] = useState<Row[]>([]);
  const [jobs, setJobs] = useState<Row[]>([]);
  const [apps, setApps] = useState<Row[]>([]);
  const [reports, setReports] = useState<Row[]>([]);
  const [support, setSupport] = useState<Row[]>([]);
  const [contact, setContact] = useState<Row[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const load = useCallback(async () => {
    // Jobs means hiring posts only, not every post in the feed
    // (open-to-work, workplace and community posts are not jobs).
    const jobsOnly = kindOrFilter("hiring");
    const [u, j, a, r, s, c] = await Promise.all([
      count("profiles"), count("posts", jobsOnly), count("job_applications"),
      count("user_reports"), count("support_messages"), count("contact_inquiries"),
    ]);
    setNumbers({
      Users: u.value, Jobs: j.value, Applications: a.value,
      Reports: r.value, Support: s.value, Contact: c.value,
    });
    const [users, jobs, apps, reports, support, contact] = await Promise.all([
      list("profiles", "id,user_id,full_name,company_name,role,location,admin_blocked,created_at"),
      list("posts", "id,job_title,city,hidden_from_feed,is_public,created_at", jobsOnly),
      list("job_applications", "id,status,created_at"),
      list("user_reports", "id,reason,description,status,created_at"),
      list("support_messages", "id,email,subject,message,status,created_at"),
      list("contact_inquiries", "id,name,email,subject,message,status,created_at"),
    ]);
    setUsers(users.value);
    setJobs(jobs.value);
    setApps(apps.value);
    setReports(reports.value);
    setSupport(support.value);
    setContact(contact.value);
    setLoadErrors(
      [u, j, a, r, s, c, users, jobs, apps, reports, support, contact]
        .map((x) => x.error)
        .filter((e): e is string => Boolean(e)),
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

  const act = async (label: string, run: () => Promise<{ error: any }>) => {
    const { error } = await run();
    if (error) toast.error(`Could not do it: ${error.message ?? "unknown error"}`);
    else { toast.success(label); await load(); }
  };
  const confirmAct = (text: string, label: string, run: () => Promise<{ error: any }>) => {
    if (window.confirm(text)) void act(label, run);
  };

  if (allowed === null) return <Layout><p className="p-4">Loading…</p></Layout>;
  if (!allowed) return <Layout><p className="p-4">This page is only for the owner.</p></Layout>;

  const Section = ({ title, children }: any) => (
    <section className="rounded-xl border p-4 space-y-3">
      <h2 className="font-semibold">{title}</h2>{children}
    </section>
  );
  const empty = <p className="text-sm text-muted-foreground">Nothing here yet.</p>;

  return (
    <Layout>
      <main className="mx-auto max-w-3xl space-y-4 p-4">
        <h1 className="text-2xl font-bold">Admin</h1>
        <p className="text-sm text-muted-foreground">Users, jobs, reports and support in one place.</p>

        {loadErrors.length > 0 && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm space-y-1">
            <p className="font-semibold">Some admin data could not load. Numbers below may be wrong.</p>
            {loadErrors.map((e) => <p key={e}>{e}</p>)}
            <Button size="sm" variant="outline" onClick={() => void load()}>Try again</Button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          {Object.entries(numbers).map(([k, v]) => (
            <div key={k} className="rounded-xl border p-3 text-center">
              <div className="text-xl font-bold">{v}</div><div className="text-xs">{k}</div>
            </div>
          ))}
        </div>

        <Section title="Support messages">
          {support.length === 0 && contact.length === 0 ? empty : null}
          {[...support.map((m): Row => ({ ...m, kind: "support_messages" })),
            ...contact.map((m): Row => ({ ...m, kind: "contact_inquiries" }))].map((m) => (
            <div key={m.kind + m.id} className="border-t pt-2 text-sm">
              <b>{m.subject || "Message"}</b> · {plainStatus(m.status)}<br />
              {m.name ? `${m.name} · ` : ""}{m.email}<br />{m.message}
              {plainStatus(m.status) !== "Done" && (
                <div><Button size="sm" variant="outline" onClick={() =>
                  void act("Marked done", () => db.from(m.kind).update({ status: "done" }).eq("id", m.id))}>
                  Mark done</Button></div>
              )}
            </div>
          ))}
        </Section>

        <Section title="Reports">
          {reports.length === 0 ? empty : reports.map((r) => (
            <div key={r.id} className="border-t pt-2 text-sm">
              <b>{String(r.reason).replace(/_/g, " ")}</b> · {plainStatus(r.status)}<br />{r.description || ""}
              {plainStatus(r.status) !== "Done" && (
                <div><Button size="sm" variant="outline" onClick={() =>
                  void act("Marked done", () => db.from("user_reports").update({ status: "done" }).eq("id", r.id))}>
                  Mark done</Button></div>
              )}
            </div>
          ))}
        </Section>

        <Section title="Users">
          <p className="text-sm text-muted-foreground">
            Blocked users are hidden and cannot post, apply or message.
          </p>
          {users.length === 0 ? empty : users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm">
              <span className="flex-1"><b>{u.full_name || u.company_name || "No name"}</b>
                {u.location ? ` · ${u.location}` : ""}{u.admin_blocked ? " · Blocked" : ""}</span>
              <Button size="sm" variant="outline" onClick={() => confirmAct(
                u.admin_blocked
                  ? "Unblock this user? They will be visible again and can post, apply and message."
                  : "Block this user? They will be hidden and cannot post, apply or message.",
                u.admin_blocked ? "User unblocked" : "User blocked",
                () => setUserBlocked(db, u.user_id, !u.admin_blocked))}>
                {u.admin_blocked ? "Unblock" : "Block"}</Button>
              <Button size="sm" variant="destructive" onClick={() => {
                const typed = window.prompt("Delete this user for good? Type DELETE");
                if (typed === "DELETE") void act("User deleted", () => db.rpc("admin_delete_user", { target_user_id: u.user_id }));
              }}>Delete</Button>
            </div>
          ))}
        </Section>

        <Section title="Jobs">
          {jobs.length === 0 ? empty : jobs.map((j) => (
            <div key={j.id} className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm">
              <span className="flex-1"><b>{j.job_title}</b>{j.city ? ` · ${j.city}` : ""}
                {j.hidden_from_feed ? " · Hidden" : ""}</span>
              <Button size="sm" variant="outline" onClick={() => confirmAct(
                j.hidden_from_feed ? "Show this job again?" : "Hide this job? People will not see it.",
                j.hidden_from_feed ? "Job shown" : "Job hidden",
                () => db.from("posts").update({ hidden_from_feed: !j.hidden_from_feed, is_public: j.hidden_from_feed }).eq("id", j.id))}>
                {j.hidden_from_feed ? "Show" : "Hide"}</Button>
              <Button size="sm" variant="destructive" onClick={() => {
                const typed = window.prompt("Delete this job for good? Type DELETE");
                if (typed === "DELETE") void act("Job deleted", () => db.from("posts").delete().eq("id", j.id));
              }}>Delete</Button>
            </div>
          ))}
        </Section>

        <Section title="Applications">
          {apps.length === 0 ? empty : apps.map((a) => (
            <div key={a.id} className="border-t pt-2 text-sm">
              {plainStatus(a.status)} · {new Date(a.created_at).toLocaleDateString()}
            </div>
          ))}
        </Section>
      </main>
    </Layout>
  );
}
