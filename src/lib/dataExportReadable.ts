import { displayPay } from "@/lib/jobPay";
import { availabilityDisplayLabel } from "@/lib/searchFilters";
import type { ExportFileLink } from "@/lib/dataExportShape";

/**
 * Plain-English "Your Reelcruiter data" document.
 *
 * Pure formatter: takes already-fetched, already-named data (no IDs, no
 * enum values, no storage paths) and returns one self-contained HTML
 * file a non-technical person can open in any browser and print.
 * src/lib/dataExport.ts does the fetching and the naming.
 */

export interface ReadableProfile {
  fullName: string;
  email: string | null;
  location: string;
  about: string;
  languages: string[];
  availability: string | null;
  availabilityDate?: string | null;
  companyName: string;
  memberSince: string | null;
  cvFileName: string | null;
  cvUploadedAt: string | null;
}

export interface ReadableExperience {
  title: string;
  company: string;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
}

export interface ReadableEducation {
  school: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string;
}

export interface ReadableJobPosted {
  title: string;
  location: string;
  pay: string;
  postedAt: string | null;
  statusText: string;
  applicantsText: string;
}

export interface ReadablePost {
  kindText: string;
  title: string;
  text: string;
  postedAt: string | null;
}

export interface ReadableApplicationSent {
  jobTitle: string;
  company: string;
  appliedAt: string | null;
  status: string | null;
  coverNote: string;
}

export interface ReadableApplicationReceived {
  jobTitle: string;
  candidateName: string;
  appliedAt: string | null;
  status: string | null;
}

export interface ReadableInvite {
  jobTitle: string;
  company: string;
  invitedAt: string | null;
  status: string | null;
}

export interface ReadableMessage {
  fromMe: boolean;
  text: string;
  at: string | null;
}

export interface ReadableConversation {
  withName: string;
  messages: ReadableMessage[];
}

export interface ReadableNotification {
  text: string;
  at: string | null;
}

export interface ReadableExportInput {
  exportedAt: string;
  profile: ReadableProfile;
  experiences: ReadableExperience[];
  skills: string[];
  education: ReadableEducation[];
  jobsPosted: ReadableJobPosted[];
  otherPosts: ReadablePost[];
  applicationsSent: ReadableApplicationSent[];
  applicationsReceived: ReadableApplicationReceived[];
  invites: ReadableInvite[];
  conversations: ReadableConversation[];
  notifications: ReadableNotification[];
  certificates?: { name: string; issuer: string; year: string }[];
  savedJobs?: { jobTitle: string; savedAt: string | null }[];
  following?: string[];
  supportMessages?: { text: string; at: string | null }[];
  files: ExportFileLink[];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** "2026-12-20T12:00:00Z" -> "20 December 2026". Empty when unparseable. */
export function formatFriendlyDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Friendly date plus time, for messages and notifications. */
export function formatFriendlyDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const day = formatFriendlyDate(value);
  const time = date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${day} at ${time}`;
}

/** Plain words for an application status, with a one-line explanation. */
export function applicationStatusText(status: string | null | undefined): {
  label: string;
  explanation: string;
} {
  switch ((status ?? "").toLowerCase()) {
    case "shortlisted":
      return { label: "Shortlisted", explanation: "The employer liked your application." };
    case "viewed":
      return { label: "Seen", explanation: "The employer opened your application." };
    case "rejected":
      return {
        label: "Not selected",
        explanation: "The employer did not select you this time.",
      };
    case "withdrawn":
      return { label: "Withdrawn", explanation: "You withdrew this application." };
    case "new":
    case "pending":
    default:
      return { label: "Applied", explanation: "The employer has your application." };
  }
}

/** Plain words for an invite status. */
export function inviteStatusText(status: string | null | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "applied":
      return "You applied";
    case "declined":
      return "You declined";
    case "sent":
    default:
      return "Waiting for your reply";
  }
}

/** Structured pay in words: "€15 per hour". Falls back to free text. */
export function readablePay(post: {
  salary?: string | null;
  pay_amount?: number | null;
  pay_amount_max?: number | null;
  pay_currency?: string | null;
  pay_period?: string | null;
}): string {
  const text = displayPay({
    salary: post.salary,
    payAmount: post.pay_amount,
    payAmountMax: post.pay_amount_max,
    payCurrency: post.pay_currency,
    payPeriod: post.pay_period,
  });
  return text.replace("/hour", " per hour").replace("/month", " per month").replace("/year", " per year");
}

function row(label: string, value: string): string {
  if (!value.trim()) return "";
  return `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

function section(title: string, body: string): string {
  return `<section><h2>${escapeHtml(title)}</h2>${body}</section>`;
}

function empty(text: string): string {
  return `<p class="empty">${escapeHtml(text)}</p>`;
}

function profileSection(input: ReadableExportInput): string {
  const p = input.profile;
  const availability = availabilityDisplayLabel(p.availability, p.availabilityDate);
  const rows = [
    row("Name", p.fullName),
    row("Email", p.email ?? ""),
    row("Company", p.companyName),
    row("Location", p.location),
    row("Member since", formatFriendlyDate(p.memberSince)),
    row("Languages", p.languages.join(", ")),
    row("When you can start", availability),
    row("About you", p.about),
    row("Your CV file", p.cvFileName ?? ""),
    row("CV uploaded", formatFriendlyDate(p.cvUploadedAt)),
  ].join("");
  const skills = input.skills.length
    ? `<h3>Your skills</h3><p>${input.skills.map(escapeHtml).join(", ")}</p>`
    : "";
  const experiences = input.experiences.length
    ? `<h3>Your work experience</h3><ul>${input.experiences
        .map((exp) => {
          const when = exp.isCurrent
            ? `since ${formatFriendlyDate(exp.startDate)}`
            : `${formatFriendlyDate(exp.startDate)} to ${formatFriendlyDate(exp.endDate)}`;
          const place = exp.company ? ` at ${exp.company}` : "";
          return `<li><strong>${escapeHtml(exp.title)}</strong>${escapeHtml(place)} (${escapeHtml(when)})</li>`;
        })
        .join("")}</ul>`
    : "";
  const education = input.education.length
    ? `<h3>Your education</h3><ul>${input.education
        .map((edu) => {
          const what = [edu.degree, edu.field].filter(Boolean).join(", ");
          const years = [edu.startYear, edu.endYear].filter(Boolean).join(" to ");
          return `<li><strong>${escapeHtml(edu.school)}</strong>${what ? `, ${escapeHtml(what)}` : ""}${years ? ` (${escapeHtml(years)})` : ""}</li>`;
        })
        .join("")}</ul>`
    : "";
  return section(
    "Your profile",
    `<table>${rows}</table>${skills}${experiences}${education}`
  );
}

function jobsPostedSection(input: ReadableExportInput): string {
  if (!input.jobsPosted.length) {
    return section("Jobs you posted", empty("You have not posted any jobs yet."));
  }
  const items = input.jobsPosted
    .map(
      (job) => `<div class="card">
        <h3>${escapeHtml(job.title)}</h3>
        <table>${[
          row("Location", job.location),
          row("Pay", job.pay),
          row("Posted", formatFriendlyDate(job.postedAt)),
          row("Status", job.statusText),
          row("Applications", job.applicantsText),
        ].join("")}</table>
      </div>`
    )
    .join("");
  return section("Jobs you posted", items);
}

function applicationsSentSection(input: ReadableExportInput): string {
  if (!input.applicationsSent.length) {
    return section("Your applications", empty("You have not applied to any jobs yet."));
  }
  const items = input.applicationsSent
    .map((app) => {
      const status = applicationStatusText(app.status);
      return `<div class="card">
        <h3>${escapeHtml(app.jobTitle)}</h3>
        <table>${[
          row("Company", app.company),
          row("Applied", formatFriendlyDate(app.appliedAt)),
          row("Status", `${status.label}: ${status.explanation}`),
          row("Your message to the employer", app.coverNote),
        ].join("")}</table>
      </div>`;
    })
    .join("");
  return section("Your applications", items);
}

function applicationsReceivedSection(input: ReadableExportInput): string {
  if (!input.applicationsReceived.length) {
    return section(
      "Applications you received",
      empty("Nobody has applied to your jobs yet.")
    );
  }
  const items = input.applicationsReceived
    .map((app) => {
      const status = applicationStatusText(app.status);
      return `<div class="card">
        <h3>${escapeHtml(app.candidateName)}</h3>
        <table>${[
          row("Applied for", app.jobTitle),
          row("Applied", formatFriendlyDate(app.appliedAt)),
          row("Status", status.label),
        ].join("")}</table>
      </div>`;
    })
    .join("");
  return section("Applications you received", items);
}

function invitesSection(input: ReadableExportInput): string {
  if (!input.invites.length) {
    return section("Invites you received", empty("No employer has invited you yet."));
  }
  const items = input.invites
    .map(
      (invite) => `<div class="card">
        <h3>${escapeHtml(invite.jobTitle)}</h3>
        <table>${[
          row("Company", invite.company),
          row("Invited", formatFriendlyDate(invite.invitedAt)),
          row("Status", inviteStatusText(invite.status)),
        ].join("")}</table>
      </div>`
    )
    .join("");
  return section("Invites you received", items);
}

function otherPostsSection(input: ReadableExportInput): string {
  if (!input.otherPosts.length) return "";
  const items = input.otherPosts
    .map(
      (post) => `<div class="card">
        <h3>${escapeHtml(post.title || post.kindText)}</h3>
        <p class="meta">${escapeHtml(post.kindText)}${post.postedAt ? `, ${escapeHtml(formatFriendlyDate(post.postedAt))}` : ""}</p>
        ${post.text ? `<p>${escapeHtml(post.text)}</p>` : ""}
      </div>`
    )
    .join("");
  return section("Your other posts", items);
}

function messagesSection(input: ReadableExportInput): string {
  const withMessages = input.conversations.filter((c) => c.messages.length);
  if (!withMessages.length) {
    return section("Your messages", empty("You have no messages yet."));
  }
  const items = withMessages
    .map((conv) => {
      const lines = conv.messages
        .map(
          (msg) =>
            `<p class="msg"><strong>${msg.fromMe ? "You" : escapeHtml(conv.withName)}</strong> <span class="meta">${escapeHtml(formatFriendlyDateTime(msg.at))}</span><br>${escapeHtml(msg.text)}</p>`
        )
        .join("");
      return `<div class="card"><h3>Conversation with ${escapeHtml(conv.withName)}</h3>${lines}</div>`;
    })
    .join("");
  return section("Your messages", items);
}

function notificationsSection(input: ReadableExportInput): string {
  if (!input.notifications.length) {
    return section("Your notifications", empty("You have no notifications yet."));
  }
  const items = input.notifications
    .map(
      (n) =>
        `<li>${escapeHtml(n.text)} <span class="meta">${escapeHtml(formatFriendlyDateTime(n.at))}</span></li>`
    )
    .join("");
  return section("Your notifications", `<ul>${items}</ul>`);
}

function extrasSection(input: ReadableExportInput): string {
  const parts: string[] = [];
  if (input.certificates?.length) {
    parts.push(`<h3>Your certificates</h3><ul>${input.certificates.map((c) => `<li><strong>${escapeHtml(c.name)}</strong>${c.issuer ? `, ${escapeHtml(c.issuer)}` : ""}${c.year ? ` (${escapeHtml(c.year)})` : ""}</li>`).join("")}</ul>`);
  }
  if (input.savedJobs?.length) {
    parts.push(`<h3>Jobs you saved</h3><ul>${input.savedJobs.map((j) => `<li>${escapeHtml(j.jobTitle)} <span class="meta">${escapeHtml(formatFriendlyDate(j.savedAt))}</span></li>`).join("")}</ul>`);
  }
  if (input.following?.length) {
    parts.push(`<h3>People and companies you follow</h3><p>${input.following.map(escapeHtml).join(", ")}</p>`);
  }
  if (input.supportMessages?.length) {
    parts.push(`<h3>Messages you sent to support</h3><ul>${input.supportMessages.map((m) => `<li>${escapeHtml(m.text)} <span class="meta">${escapeHtml(formatFriendlyDateTime(m.at))}</span></li>`).join("")}</ul>`);
  }
  return parts.length ? section("More of your data", parts.join("")) : "";
}

function filesSection(input: ReadableExportInput): string {
  const linked = input.files.filter((f) => f.url);
  if (!linked.length) return "";
  const items = linked
    .map(
      (f) =>
        `<li><a href="${escapeHtml(f.url as string)}">${escapeHtml(f.label)}</a></li>`
    )
    .join("");
  return section(
    "Your files",
    `<p>These links work for about one hour after this download. Open them soon and save the files if you want to keep them.</p><ul>${items}</ul>`
  );
}

function aboutDataSection(): string {
  return section(
    "What we store and why",
    `<p>Reelcruiter stores the information in this file so employers and job seekers can find each other, apply, and talk. Others see your CV without phone and email. Only an employer you apply to sees your full CV with contact details. We never sell your data.</p>
     <p>Questions about your data, or want something corrected or deleted? Email us at <a href="mailto:support@reelcruiter.com">support@reelcruiter.com</a>.</p>`
  );
}

const STYLES = `
  body { font-family: -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1f2937; margin: 0; background: #f8fafc; }
  .wrap { max-width: 760px; margin: 0 auto; padding: 24px 20px 48px; }
  header { background: #1A2744; color: #ffffff; border-radius: 12px; padding: 24px; margin-bottom: 24px; }
  header .brand { font-size: 22px; font-weight: 700; }
  header .brand span { color: #FB923C; }
  header h1 { font-size: 26px; margin: 10px 0 4px; }
  header p { margin: 0; color: #cbd5e1; font-size: 14px; }
  section { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px 24px; margin-bottom: 16px; }
  h2 { font-size: 19px; color: #1A2744; border-bottom: 3px solid #F97316; padding-bottom: 6px; margin: 0 0 14px; }
  h3 { font-size: 16px; color: #1A2744; margin: 14px 0 8px; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; vertical-align: top; color: #64748b; font-weight: 600; padding: 4px 12px 4px 0; width: 190px; font-size: 14px; }
  td { padding: 4px 0; font-size: 14px; }
  .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin-bottom: 12px; }
  .card h3 { margin-top: 2px; }
  .empty { color: #64748b; font-size: 14px; }
  .meta { color: #94a3b8; font-size: 12px; }
  .msg { font-size: 14px; margin: 8px 0; }
  a { color: #ea580c; }
  ul { padding-left: 18px; font-size: 14px; }
  li { margin: 4px 0; }
  footer { color: #94a3b8; font-size: 12px; text-align: center; margin-top: 24px; }
  @media print { body { background: #ffffff; } section { border: none; padding: 8px 0; } .wrap { max-width: none; } }
`;

/** Build the full readable HTML document. */
export function buildReadableExportHtml(input: ReadableExportInput): string {
  const exported = formatFriendlyDate(input.exportedAt);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Your Reelcruiter data</title>
<style>${STYLES}</style>
</head>
<body>
<div class="wrap">
<header>
  <div class="brand">Reel<span>Cruiter</span></div>
  <h1>Your Reelcruiter data</h1>
  <p>Downloaded on ${escapeHtml(exported)}. This file has your account information.</p>
</header>
${profileSection(input)}
${jobsPostedSection(input)}
${applicationsSentSection(input)}
${applicationsReceivedSection(input)}
${invitesSection(input)}
${otherPostsSection(input)}
${messagesSection(input)}
${notificationsSection(input)}
${extrasSection(input)}
${filesSection(input)}
${aboutDataSection()}
<footer>Reelcruiter, your data in plain words. Questions: support@reelcruiter.com</footer>
</div>
</body>
</html>`;
}
