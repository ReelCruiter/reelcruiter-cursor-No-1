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

// Columns added by the admin migration. Before that migration is
// applied live, selecting them errors and the whole list comes back
// empty (users count 2 but list "Nothing here yet"). Retry without.
export const ADMIN_NEW_COLUMNS = ["admin_blocked", "status"] as const;

export function withoutNewColumns(cols: string): string {
  return cols.split(",").map((c) => c.trim())
    .filter((c) => !(ADMIN_NEW_COLUMNS as readonly string[]).includes(c))
    .join(",");
}
