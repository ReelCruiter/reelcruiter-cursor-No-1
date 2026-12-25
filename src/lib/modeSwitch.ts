import type { UserMode } from "@/lib/userMode";

/**
 * Deep-link mode switching (Muhammad, 2026-12-20).
 *
 * Every account has a job-seeker side and an employer side.
 * Following a link must land on the side the link belongs to:
 * an invite email opens the job-seeker side even if the
 * employer side was used last, and an employer link opens the
 * employer side. Email and push links carry ?mode=seeker or
 * ?mode=hiring. In-app Alerts are separated by side instead
 * (see notificationVisibleInMode), so in-app taps never need
 * a switch. Pure decisions live here so they are unit-tested;
 * the wiring in Layout and PostDetail only executes them.
 */

export type ModeSwitchDecision =
  | { action: "switch"; targetMode: UserMode }
  | { action: "none" }
  | { action: "defer" }
  | { action: "ignore" };

/** Map a ?mode= value to a UserMode. Anything else is invalid. */
export function parseModeParam(param: string | null | undefined): UserMode | null {
  if (param === "seeker") return "job_seeker";
  if (param === "hiring") return "hiring";
  return null;
}

export function resolveModeSwitch(input: {
  param: string | null | undefined;
  activeMode: UserMode | null;
  signedIn: boolean;
}): ModeSwitchDecision {
  if (input.param === null || input.param === undefined || input.param === "") {
    return { action: "none" };
  }
  const targetMode = parseModeParam(input.param);
  if (!targetMode) return { action: "ignore" };
  // Signed out: keep the parameter through sign-in and decide
  // once auth resolves. Signed in but mode not loaded yet:
  // wait for it rather than guessing.
  if (!input.signedIn || input.activeMode === null) return { action: "defer" };
  if (targetMode === input.activeMode) return { action: "none" };
  return { action: "switch", targetMode };
}

/**
 * The one side pop-up wording (Muhammad, 2026-12-20): shown
 * on every side change and every email/push landing, switch
 * or already-there, so he always knows which side he is on.
 * Used by deep links, push taps, the pending-invite
 * auto-switch, the Apply guard and the manual Settings switch.
 */
export function modeSwitchToast(targetMode: UserMode): string {
  return targetMode === "hiring"
    ? "You're viewing as an employer"
    : "You're viewing as a job seeker";
}

/**
 * How long the side pop-up stays on screen. Longer than the
 * toast default: on a cold link landing the user may still
 * be taking in the page, and Muhammad must always be told
 * which side he landed on (2026-12-20: the switch happened
 * but he saw no pop-up). Applied only at modeSwitchToast
 * call sites; other toasts keep the global default.
 */
export const MODE_TOAST_DURATION_MS = 3000;

export function modeSwitchToastOptions(): { duration: number } {
  return { duration: MODE_TOAST_DURATION_MS };
}

/**
 * Run a callback once the destination of a link landing has
 * settled on screen: two animation frames, so the route has
 * committed and painted before the callback fires. Used to
 * defer the side pop-up on deep-link landings, so its full
 * display time runs while the user is looking at the final
 * page instead of expiring during boot and loading.
 */
export function afterDestinationSettles(callback: () => void): void {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => requestAnimationFrame(callback));
  } else {
    setTimeout(callback, 0);
  }
}

/**
 * Job-page safety: a viewer with a pending invite for the job
 * being viewed belongs on the job-seeker side so the invite
 * banner and Apply work in seeker context. The job owner
 * never switches away from hiring on their own job page.
 */
export function shouldAutoSwitchForPendingInvite(input: {
  hasPendingInvite: boolean;
  isOwnPost: boolean;
  activeMode: UserMode | null;
}): boolean {
  return input.hasPendingInvite && !input.isOwnPost && input.activeMode === "hiring";
}

/**
 * Job-page safety, widened (Muhammad, 2026-12-20): links from
 * emails sent before ?mode= existed carry no parameter, so the
 * job page itself must recognise a candidate landing. A viewer
 * in employer view who is tied to this job as a candidate, by
 * any invite (sent, applied or declined) or by an active
 * application, belongs on the job-seeker side. The job owner
 * never switches on their own job, and plain Feed browsing to
 * a job with no such relationship never switches.
 */
export function shouldAutoSwitchToSeekerForJob(input: {
  hasInviteRelationship: boolean;
  hasActiveApplication: boolean;
  isOwnPost: boolean;
  activeMode: UserMode | null;
}): boolean {
  return (
    input.activeMode === "hiring" &&
    !input.isOwnPost &&
    (input.hasInviteRelationship || input.hasActiveApplication)
  );
}

/**
 * Routes that belong to one side only. They are unreachable
 * from the other side's tabs, so landing on one in the wrong
 * view only happens through a link or a stale bookmark, and
 * the view switches to match. Everything else returns null
 * and never forces a switch.
 */
export function routeModeRequirement(pathname: string): UserMode | null {
  if (pathname === "/applications") return "job_seeker";
  if (pathname === "/my-jobs" || pathname.startsWith("/my-jobs/")) return "hiring";
  return null;
}

/**
 * Mode-separated Alerts (Muhammad, 2026-12-20): the employer
 * side shows only employer notifications, the job-seeker side
 * only job-seeker notifications. Neutral events (no
 * role_context: messages, follows, likes, comments) belong to
 * both sides. A null active mode means the mode has not loaded
 * yet; the app treats that as the job-seeker side.
 */
export function notificationVisibleInMode(
  notification: { type?: string; role_context?: string | null },
  activeMode: UserMode | null,
): boolean {
  // Message rows carry the conversation's role_context, which
  // is the sender-side context (a seeker messaging an employer
  // creates a job_seeker conversation), so mode-filtering them
  // hides the employer's message alert in hiring view (audit
  // 2026-12-25). Messages are neutral: show on both sides.
  if (notification.type === "message") return true;
  const mode = activeMode ?? "job_seeker";
  if (notification.role_context === "hiring") return mode === "hiring";
  if (notification.role_context === "job_seeker") return mode === "job_seeker";
  return true;
}

/**
 * Alerts badge count for one side: unseen (not read, not seen)
 * notifications visible in that mode. Message notifications
 * are excluded; Messages has its own badge. A missing `seen`
 * value counts as unseen, matching the pre-migration fallback.
 */
export function countBadgeNotifications(
  notifications: Array<{
    type: string;
    read: boolean;
    seen?: boolean | null;
    role_context?: string | null;
  }>,
  activeMode: UserMode | null,
): number {
  return notifications.filter(
    (n) =>
      n.type !== "message" &&
      !n.read &&
      !n.seen &&
      notificationVisibleInMode(n, activeMode),
  ).length;
}

/**
 * Safe post-login return path. Only same-app paths are kept,
 * so a crafted link cannot bounce a fresh sign-in elsewhere.
 * Returns null when there is nothing safe to return to.
 */
export function postLoginReturnPath(candidate: unknown): string | null {
  if (typeof candidate !== "string") return null;
  const path = candidate.trim();
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path === "/signin" || path.startsWith("/signin?")) return null;
  if (path === "/signup" || path.startsWith("/signup?")) return null;
  return path;
}
