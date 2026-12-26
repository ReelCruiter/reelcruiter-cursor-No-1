export const ADMIN_EMAILS = ["mabbas89k@gmail.com", "support@reelcruiter.com"] as const;

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return (ADMIN_EMAILS as readonly string[]).includes(email.trim().toLowerCase());
}

export function plainStatus(status: string | null | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "open":
    case "pending":
    case "new":
      return "Open";
    case "done":
    case "closed":
    case "resolved":
      return "Done";
    default:
      return status ? status.replace(/_/g, " ") : "Open";
  }
}
