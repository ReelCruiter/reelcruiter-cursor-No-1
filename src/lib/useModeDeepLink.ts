import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/lib/authCache";
import { useUserMode } from "@/lib/userMode";
import { useProfileStore } from "@/lib/profileStore";
import {
  modeSwitchToast,
  parseModeParam,
  resolveModeSwitch,
} from "@/lib/modeSwitch";

/**
 * Apply ?mode=seeker / ?mode=hiring deep links (email links).
 * Runs in Layout so it covers every signed-in page. Signed-out
 * visitors keep the parameter: RequireAuth and the sign-in
 * return path carry it through sign-in, and this effect
 * decides again once auth and the active mode resolve. After
 * handling, the parameter is removed with a replace
 * navigation so back and refresh behave normally.
 */
export function useModeDeepLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const { ready, userId } = useAuth();
  const { mode, loading, switchMode } = useUserMode();
  const loadProfileFromDb = useProfileStore((s) => s.loadProfileFromDb);
  const loadPostsFromDb = useProfileStore((s) => s.loadPostsFromDb);
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const param = params.get("mode");
    if (param === null) return;
    if (!ready || loading) return;

    const decision = resolveModeSwitch({
      param,
      activeMode: mode,
      signedIn: !!userId,
    });
    if (decision.action === "defer") return;

    const handleKey = `${location.pathname}${location.search}`;
    if (handledRef.current === handleKey) return;
    handledRef.current = handleKey;

    const stripParam = () => {
      const next = new URLSearchParams(location.search);
      next.delete("mode");
      const search = next.toString();
      navigate(
        `${location.pathname}${search ? `?${search}` : ""}${location.hash}`,
        { replace: true },
      );
    };

    if (decision.action !== "switch") {
      // Landing pop-up on every email/push landing: already on
      // the link's side still confirms which side he is on.
      // Invalid params stay silent.
      const targetMode = parseModeParam(param);
      if (decision.action === "none" && targetMode) {
        toast.success(modeSwitchToast(targetMode));
      }
      stripParam();
      return;
    }

    let cancelled = false;
    void (async () => {
      const { error } = await switchMode(decision.targetMode);
      if (cancelled) return;
      if (error) {
        toast.error(error);
      } else {
        toast.success(modeSwitchToast(decision.targetMode));
        await Promise.all([loadProfileFromDb(), loadPostsFromDb()]);
      }
      stripParam();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, location.hash, ready, userId, mode, loading]);
}
