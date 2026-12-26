/**
 * Pure shape of the "Download my data" JSON export.
 * Kept free of Supabase imports so it can be unit-tested directly;
 * src/lib/dataExport.ts does the fetching and downloading, and
 * src/lib/dataExportReadable.ts builds the plain-English file.
 */

export interface ExportFileLink {
  kind: "cv" | "intro_video" | "experience_video" | "post_video";
  label: string;
  /** Signed URL, valid for about an hour after export. */
  url: string | null;
}

export interface ReelcruiterDataExport {
  exported_at: string;
  account: { user_id: string; email: string | null };
  profile: Record<string, unknown> | null;
  experiences: unknown[];
  skills: unknown[];
  education: unknown[];
  /** Applications this user sent. */
  applications_sent: unknown[];
  /** Job posts this user published. */
  posts: unknown[];
  /** Metadata of applications received on this user's posts. */
  applications_received: unknown[];
  /** Job invites this user received. */
  invites_received: unknown[];
  conversations: unknown[];
  messages: unknown[];
  /** Notifications addressed to this user (most recent first, capped). */
  notifications: unknown[];
  certificates: unknown[];
  saved_jobs: unknown[];
  follows: unknown[];
  support_messages: unknown[];
  files: ExportFileLink[];
  notes: string[];
}

export interface ExportParts {
  userId: string;
  email: string | null;
  profile: Record<string, unknown> | null;
  experiences: unknown[];
  skills: unknown[];
  education: unknown[];
  applicationsSent: unknown[];
  posts: unknown[];
  applicationsReceived: unknown[];
  invitesReceived?: unknown[];
  conversations: unknown[];
  messages: unknown[];
  notifications?: unknown[];
  certificates?: unknown[];
  savedJobs?: unknown[];
  follows?: unknown[];
  supportMessages?: unknown[];
  files: ExportFileLink[];
  exportedAt?: string;
}

/** Pure assembler (unit-tested): shapes raw query results into the export. */
export function assembleExportData(parts: ExportParts): ReelcruiterDataExport {
  return {
    exported_at: parts.exportedAt ?? new Date().toISOString(),
    account: { user_id: parts.userId, email: parts.email },
    profile: parts.profile,
    experiences: parts.experiences,
    skills: parts.skills,
    education: parts.education,
    applications_sent: parts.applicationsSent,
    posts: parts.posts,
    applications_received: parts.applicationsReceived,
    invites_received: parts.invitesReceived ?? [],
    conversations: parts.conversations,
    messages: parts.messages,
    notifications: parts.notifications ?? [],
    certificates: parts.certificates ?? [],
    saved_jobs: parts.savedJobs ?? [],
    follows: parts.follows ?? [],
    support_messages: parts.supportMessages ?? [],
    files: parts.files,
    notes: [
      "File links are signed and stop working about one hour after export. Download the files themselves if you want to keep them.",
      "This file has your account information.",
    ],
  };
}
