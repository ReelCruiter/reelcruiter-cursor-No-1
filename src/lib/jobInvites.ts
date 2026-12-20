import { supabase } from "@/integrations/supabase/client";
import { awaitCurrentUserId } from "@/lib/authCache";
import { fetchMyJobs } from "@/lib/applications";
import { isActiveApplicationStatus } from "@/lib/profileFields";
import { recordEmployerUsage } from "@/lib/employerUsage";
import { inviterLabel } from "@/lib/notificationCopy";
import { firstMeaningfulWord } from "@/lib/avatarDisplay";

/**
 * Invite to apply.
 *
 * A candidate's contact details stay hidden in the CV preview until they
 * apply to one of the employer's jobs (Step 1.2). When an
 * employer opens a candidate they cannot see yet, the locked
 * card explains that plainly and offers an invite: pick one or
 * more active jobs, the candidate gets an Alerts notification
 * (and an email) linking to the job, and applying unlocks the
 * full profile. Privacy is unchanged: nothing is revealed
 * before an application, and chat gating is untouched.
 *
 * Invites live in job_invites (migration 20261220140000). One
 * row per employer + candidate + job. Re-inviting after a
 * decline upserts the row back to "sent". Applying flips
 * matching rows to "applied" by trigger.
 */

export type InviteStatus = "sent" | "applied" | "declined";

export interface JobInvite {
  id: string;
  employerId: string;
  candidateId: string;
  jobId: string;
  status: InviteStatus;
  createdAt: string;
  updatedAt: string;
}

interface InviteRow {
  id: string;
  employer_id: string;
  candidate_id: string;
  job_id: string;
  status: string;
  created_at: string;
  updated_at: string;
}

function rowToInvite(row: InviteRow): JobInvite {
  return {
    id: row.id,
    employerId: row.employer_id,
    candidateId: row.candidate_id,
    jobId: row.job_id,
    status: (["sent", "applied", "declined"].includes(row.status)
      ? row.status
      : "sent") as InviteStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * First name for friendly copy ("Invite Emma to apply...").
 * Placeholder tokens are skipped, like avatar initials, so a
 * test account named "TEST QA Emma - Please Delete" still
 * reads "Invite Emma" instead of "Invite TEST".
 */
export function candidateFirstName(fullName: string | null | undefined): string {
  return firstMeaningfulWord(fullName) ?? "them";
}

/**
 * Job-page banner for an invited candidate. Muhammad's format
 * (2026-12-20): "Abbas from reelcruiter.com invited you to
 * apply for this job." Person and company together, either
 * alone when the other is missing, and the generic wording
 * only when neither name is available.
 */
export function inviteBannerText(
  personName: string | null | undefined,
  companyName: string | null | undefined,
): string {
  const label = inviterLabel(personName, companyName);
  if (!label) return "You were invited to apply for this job.";
  return `${label} invited you to apply for this job.`;
}

export type InviteCardState =
  | { kind: "none" }
  | { kind: "sent"; jobTitles: string[] }
  | { kind: "declined" }
  | { kind: "applied"; canInviteAnother: boolean };

/**
 * Which invite card an employer sees on a locked candidate
 * profile. Pure: unit-tested.
 *
 * - applied: contact access is open (an active application
 *   exists), so the unlocked CV view shows instead of the
 *   locked card. When the employer still has open jobs this
 *   candidate has not applied to, a compact "Invite to another
 *   job" action stays available under the CV view (Muhammad,
 *   2026-12-20: applying to one job must not remove every
 *   invite path). An invite row with status "applied" is NOT
 *   enough on its own: once the application ends (withdrawn
 *   or rejected) access closes and those rows are history, so
 *   the employer can invite again.
 * - sent: at least one invite is waiting. The card names the
 *   jobs and offers inviting to another job.
 * - declined: every invite was declined and none is waiting.
 *   The card offers a plain re-invite.
 * - none: no invites yet. The card explains the privacy rule
 *   and offers the first invite.
 *
 * otherOpenJobCount counts the employer's active jobs this
 * candidate has neither applied to nor a pending invite for.
 */
export function inviteCardState(
  invites: readonly JobInvite[],
  hasContactAccess: boolean,
  jobTitleById: Readonly<Record<string, string>>,
  otherOpenJobCount = 0,
): InviteCardState {
  const applied: InviteCardState = {
    kind: "applied",
    canInviteAnother: otherOpenJobCount > 0,
  };
  if (hasContactAccess) return applied;
  const sent = invites.filter((i) => i.status === "sent");
  if (sent.length > 0) {
    return {
      kind: "sent",
      jobTitles: sent.map((i) => jobTitleById[i.jobId]?.trim() || "your job"),
    };
  }
  if (invites.some((i) => i.status === "declined")) return { kind: "declined" };
  return { kind: "none" };
}

/** Invites the signed-in employer sent to one candidate. */
export async function fetchEmployerInvitesForCandidate(
  candidateId: string,
): Promise<JobInvite[]> {
  const uid = await awaitCurrentUserId();
  if (!uid) return [];
  const { data } = await supabase
    .from("job_invites")
    .select("id, employer_id, candidate_id, job_id, status, created_at, updated_at")
    .eq("employer_id", uid)
    .eq("candidate_id", candidateId)
    .order("created_at", { ascending: false });
  return ((data ?? []) as InviteRow[]).map(rowToInvite);
}

/**
 * The signed-in candidate's invite for one job in any status
 * (sent, applied or declined), if any. The job page uses it
 * to recognise a candidate landing from a link without a
 * ?mode= parameter; the pending banner keys off status sent.
 */
export async function fetchViewerInviteForJob(jobId: string): Promise<JobInvite | null> {
  const uid = await awaitCurrentUserId();
  if (!uid) return null;
  const { data } = await supabase
    .from("job_invites")
    .select("id, employer_id, candidate_id, job_id, status, created_at, updated_at")
    .eq("candidate_id", uid)
    .eq("job_id", jobId)
    .maybeSingle();
  return data ? rowToInvite(data as InviteRow) : null;
}

/** The signed-in candidate's pending invite for one job, if any. */
export async function fetchPendingInviteForJob(jobId: string): Promise<JobInvite | null> {
  const uid = await awaitCurrentUserId();
  if (!uid) return null;
  const { data } = await supabase
    .from("job_invites")
    .select("id, employer_id, candidate_id, job_id, status, created_at, updated_at")
    .eq("candidate_id", uid)
    .eq("job_id", jobId)
    .eq("status", "sent")
    .maybeSingle();
  return data ? rowToInvite(data as InviteRow) : null;
}

/** Job ids the signed-in candidate has a pending invite for. */
export async function fetchPendingInviteJobIds(): Promise<Set<string>> {
  const uid = await awaitCurrentUserId();
  if (!uid) return new Set();
  const { data } = await supabase
    .from("job_invites")
    .select("job_id")
    .eq("candidate_id", uid)
    .eq("status", "sent");
  return new Set(((data ?? []) as { job_id: string }[]).map((r) => r.job_id));
}

export interface InviteDialogJob {
  id: string;
  title: string;
  alreadyApplied: boolean;
  alreadyInvited: boolean;
}

/**
 * Mark invite-dialog jobs from the candidate's applications and
 * pending invites. Pure: unit-tested.
 *
 * Only an ACTIVE application (new, viewed, shortlisted) counts
 * as already applied. A rejected or withdrawn application
 * leaves the job invitable again, so an employer can invite
 * the candidate back after an application ends.
 */
export function buildInviteDialogJobs(
  jobs: readonly { id: string; title: string }[],
  applications: readonly { post_id: string; status: string | null }[],
  invites: readonly JobInvite[],
): InviteDialogJob[] {
  const appliedIds = new Set(
    applications
      .filter((a) => isActiveApplicationStatus(a.status))
      .map((a) => a.post_id),
  );
  const invitedIds = new Set(
    invites.filter((i) => i.status === "sent").map((i) => i.jobId),
  );
  return jobs.map((j) => ({
    id: j.id,
    title: j.title || "Job post",
    alreadyApplied: appliedIds.has(j.id),
    alreadyInvited: invitedIds.has(j.id),
  }));
}

/**
 * Jobs for the invite dialog: the employer's active listings,
 * marking jobs this candidate already applied to (disabled)
 * and jobs with a pending invite.
 */
export async function fetchInviteDialogJobs(
  candidateId: string,
): Promise<InviteDialogJob[]> {
  const uid = await awaitCurrentUserId();
  if (!uid) return [];
  const jobs = (await fetchMyJobs()).filter((j) => j.status === "active");
  if (jobs.length === 0) return [];
  const jobIds = jobs.map((j) => j.id);
  const [{ data: apps }, invites] = await Promise.all([
    supabase
      .from("job_applications")
      .select("post_id, status")
      .eq("applicant_id", candidateId)
      .in("post_id", jobIds),
    fetchEmployerInvitesForCandidate(candidateId),
  ]);
  return buildInviteDialogJobs(
    jobs,
    (apps ?? []) as { post_id: string; status: string | null }[],
    invites,
  );
}

/**
 * Send invites for the selected jobs. Upsert on
 * (employer, candidate, job): re-inviting after a decline
 * resets the row to "sent" and notifies again. Records the
 * silent outreach counter once per invite (Step 4.3).
 */
export async function sendJobInvites(
  candidateId: string,
  jobIds: readonly string[],
): Promise<{ ok: boolean; error: string | null }> {
  const uid = await awaitCurrentUserId();
  if (!uid) return { ok: false, error: "not-signed-in" };
  if (jobIds.length === 0) return { ok: false, error: "no-jobs-selected" };
  const rows = jobIds.map((jobId) => ({
    employer_id: uid,
    candidate_id: candidateId,
    job_id: jobId,
    status: "sent",
    updated_at: new Date().toISOString(),
  }));
  const { error } = await supabase
    .from("job_invites")
    .upsert(rows, { onConflict: "employer_id,candidate_id,job_id" });
  if (error) return { ok: false, error: error.message };
  jobIds.forEach(() => recordEmployerUsage("outreach_sent"));
  return { ok: true, error: null };
}

/** Candidate declines their pending invite for one job. */
export async function declineInviteForJob(
  jobId: string,
): Promise<{ ok: boolean; error: string | null }> {
  const uid = await awaitCurrentUserId();
  if (!uid) return { ok: false, error: "not-signed-in" };
  const { error } = await supabase
    .from("job_invites")
    .update({ status: "declined", updated_at: new Date().toISOString() })
    .eq("candidate_id", uid)
    .eq("job_id", jobId)
    .eq("status", "sent");
  return { ok: !error, error: error?.message ?? null };
}

/** Job titles for a set of invite job ids (card copy). */
export async function fetchJobTitlesById(
  jobIds: readonly string[],
): Promise<Record<string, string>> {
  const ids = Array.from(new Set(jobIds));
  if (ids.length === 0) return {};
  const { data } = await supabase.from("posts").select("id, job_title").in("id", ids);
  const map: Record<string, string> = {};
  ((data ?? []) as { id: string; job_title: string | null }[]).forEach((p) => {
    if (p.job_title?.trim()) map[p.id] = p.job_title.trim();
  });
  return map;
}
