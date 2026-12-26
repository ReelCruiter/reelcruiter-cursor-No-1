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
// is_suspended exists live (admin migration); contact_inquiries has
// no status column live, so status stays in the retry-without list.
export const ADMIN_NEW_COLUMNS = [
  "status", "admin_notes", "replied_at",
  "is_verified", "is_featured", "is_hidden",
] as const;

export function withoutNewColumns(cols: string): string {
  return cols.split(",").map((c) => c.trim())
    .filter((c) => !(ADMIN_NEW_COLUMNS as readonly string[]).includes(c))
    .join(",");
}

/** Minimal shape of the Supabase client the admin RPC helpers need. */
export interface AdminRpcClient {
  rpc: (
    name: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/**
 * Server-side admin check via the is_admin() RPC (admin_users UUID
 * allowlist). The email list above only decides whether to show the
 * Admin link; it must never gate the page or any data. Fails closed.
 */
export async function checkIsAdmin(
  client: AdminRpcClient,
): Promise<{ isAdmin: boolean; error: string | null }> {
  try {
    const { data, error } = await client.rpc("is_admin");
    if (error) return { isAdmin: false, error: error.message };
    return { isAdmin: data === true, error: null };
  } catch (err) {
    return {
      isAdmin: false,
      error: err instanceof Error ? err.message : "Admin check failed",
    };
  }
}

/**
 * Block/unblock via the admin_set_user_blocked RPC. Clients cannot
 * update profiles.is_suspended directly; the RPC re-checks is_admin().
 * Blocked users are hidden and cannot post, apply or message.
 */
export async function setUserBlocked(
  client: AdminRpcClient,
  userId: string,
  blocked: boolean,
): Promise<{ error: { message: string } | null }> {
  try {
    const { error } = await client.rpc("admin_set_user_blocked", {
      p_user_id: userId,
      p_blocked: blocked,
    });
    return { error: error ?? null };
  } catch (err) {
    return {
      error: { message: err instanceof Error ? err.message : "Block failed" },
    };
  }
}
