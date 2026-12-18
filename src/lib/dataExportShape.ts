/**
 * Step 1.4: pure shape of the "Download my data" export.
 * Kept free of Supabase imports so it can be unit-tested directly;
 * src/lib/dataExport.ts does the fetching and downloading.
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
  conversations: unknown[];
  messages: unknown[];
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
  conversations: unknown[];
  messages: unknown[];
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
    conversations: parts.conversations,
    messages: parts.messages,
    files: parts.files,
    notes: [
      "File links are signed and stop working about one hour after export. Download the files themselves if you want to keep them.",
      "This export contains your own data only.",
    ],
  };
}

