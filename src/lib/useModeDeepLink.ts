import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/lib/authCache";
import { useUserMode, type UserMode } from "@/lib/userMode";
import { useProfileStore } from "@/lib/profileStore";
import {
  afterDestinationSettles,
  modeSwitchToast,
  modeSwitchToastOptions,
  parseModeParam,
  resolveModeSwitch,
  routeModeRequirement,
} from "@/lib/modeSwitch";

/**
 * Land every link on the side it belongs to (Muhammad,
 * 2026-12-20). Runs in Layout so it covers every signed-in
 * page.
 *
 * Two landing kinds:
 * - ?mode=seeker / ?mode=hiring deep links (email and push
 *   links). Signed-out visitors keep the parameter: RequireAuth
 *   and the sign-in return path carry it through sign-in, and
 *   this effect decides again once auth and the active mode
 *   resolve.
 * - Mode-specific routes (/applications, /my-jobs...): links
 *   from emails sent before ?mode= existed carry no parameter,
 *   so the route itself names the side. These routes are
 *   unreachable from the other side's tabs, so this only ever
 *   fires on link landings and stale bookmarks.
 *
 * Landing order matters on a cold load: the parameter is
 * stripped first so routing settles on the destination page,
 * then the switch completes. The switch is never cancelled by
 * the mode-change re-render it causes: switchMode flips the
 * cached mode optimistically, which re-runs this effect, and
 * an earlier version cancelled the in-flight handler there,
 * stranding the landing half-finished (param kept, toast and
 * reloads skipped) on the first load.
 */
export function useModeDeepLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const { ready, userId } = useAuth();
  const { mode, loading, switchMode } = useUserMode();
  const loadProfileFromDb = useProfileStore((s) => s.loadProfileFromDb);
  const loadPostsFromDb = useProfileStore((s) => s.loadPostsFromDb);
  const startedRef = useRef<Set<string>>(new Set());
  const routeAttemptRef = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || loading || !userId || mode === null) return;

    // The side pop-up waits until the destination page has
    // settled, so its full display time runs while the user
    // is looking at the final page. On a cold landing the
    // toast timer otherwise runs during boot and loading,
    // and the pop-up is gone before the page is readable
    // (Muhammad, 2026-12-20).
    const showLandingToast = (targetMode: UserMode) => {
      afterDestinationSettles(() => {
        toast.success(modeSwitchToast(targetMode), modeSwitchToastOptions());
      });
    };

    const runSwitch = (targetMode: UserMode) => {
      void (async () => {
        const { error } = await switchMode(targetMode);
        if (error) {
          toast.error(error);
          return;
        }
        showLandingToast(targetMode);
        // Refresh shell data for the new side in the
        // background; a slow reload must never block the
        // landing or the toast.
        void Promise.allSettled([loadProfileFromDb(), loadPostsFromDb()]);
      })();
    };

    const params = new URLSearchParams(location.search);
    const param = params.get("mode");

    if (param !== null) {
      const decision = resolveModeSwitch({
        param,
        activeMode: mode,
        signedIn: true,
      });
      if (decision.action === "defer") return;

      const handleKey = `${location.pathname}${location.search}`;
      if (startedRef.current.has(handleKey)) return;
      startedRef.current.add(handleKey);

      // Settle routing on the destination first, then switch.
      const next = new URLSearchParams(location.search);
      next.delete("mode");
      const search = next.toString();
      navigate(
        `${location.pathname}${search ? `?${search}` : ""}${location.hash}`,
        { replace: true },
      );

      if (decision.action === "switch") {
        runSwitch(decision.targetMode);
      } else if (decision.action === "none") {
        // Landing pop-up on every email/push landing: already
        // on the link's side still confirms which side he is
        // on. Invalid params stay silent.
        const targetMode = parseModeParam(param);
        if (targetMode) showLandingToast(targetMode);
      }
      return;
    }

    // No parameter: mode-specific routes name their side.
    const required = routeModeRequirement(location.pathname);
    if (!required || required === mode) {
      routeAttemptRef.current = null;
      return;
    }
    const attemptKey = `${location.pathname}|${required}`;
    if (routeAttemptRef.current === attemptKey) return;
    routeAttemptRef.current = attemptKey;
    runSwitch(required);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, location.hash, ready, userId, mode, loading]);
}
