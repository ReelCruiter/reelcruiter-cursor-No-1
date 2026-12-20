import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  advanceUploadProgress,
  initialUploadProgress,
  type UploadProgressReporter,
  type UploadProgressState,
} from "@/lib/videoUploadProgress";

/**
 * Runs a video upload with staged progress and a leave guard.
 *
 * The runner reports stages through the reporter it is given; a
 * ticker keeps the estimated progress moving between real updates, so
 * the bar never looks frozen. While the upload runs:
 *  - browser back is intercepted with a history guard entry (the same
 *    technique as useModalHistory, so modal-back behaviour from PR #33
 *    is preserved: the guard sits above the modal entry and back asks
 *    before anything closes),
 *  - in-app link taps are intercepted,
 *  - tab close/reload triggers the browser's own leave prompt.
 * Confirming leave performs the pending navigation; cancelling keeps
 * uploading. On failure the last runner is kept for Retry, so the
 * user never has to pick the file again.
 */

export type VideoUploadRunner<T> = (
  reporter: UploadProgressReporter,
) => Promise<{ ok: true; value: T } | { ok: false; error: string }>;

type PendingLeave =
  | { type: "back" }
  | { type: "href"; href: string }
  | { type: "host"; close: () => void };

export interface UseVideoUpload<T> {
  progress: UploadProgressState;
  isRunning: boolean;
  run: (
    runner: VideoUploadRunner<T>,
    opts?: { onSuccess?: (value: T) => void },
  ) => Promise<{ ok: true; value: T } | { ok: false; error: string }>;
  retry: () => void;
  reset: () => void;
  leavePromptOpen: boolean;
  confirmLeave: () => void;
  cancelLeave: () => void;
  /**
   * Host close interception (dialog/sheet close buttons): returns
   * true when the close was intercepted by the leave prompt.
   */
  guardClose: (close: () => void) => boolean;
}

const TICK_MS = 200;

export function useVideoUpload<T = void>(): UseVideoUpload<T> {
  const navigate = useNavigate();
  const [progress, setProgress] = useState<UploadProgressState>(initialUploadProgress);
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);

  const progressRef = useRef(progress);
  progressRef.current = progress;
  const runnerRef = useRef<VideoUploadRunner<T> | null>(null);
  const onSuccessRef = useRef<((value: T) => void) | null>(null);
  const pendingLeaveRef = useRef<PendingLeave | null>(null);
  const guardIdRef = useRef(
    `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  const guardPushedRef = useRef(false);
  const selfConsumeRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const dispatch = useCallback(
    (event: Parameters<typeof advanceUploadProgress>[1]) => {
      if (!mountedRef.current) return;
      setProgress((s) => advanceUploadProgress(s, event));
    },
    [],
  );

  const reporterRef = useRef<UploadProgressReporter>({
    setStage: (stage, opts) =>
      dispatch({ type: "setStage", stage, expectedMs: opts?.expectedMs }),
    setStageProgress: (fraction) => dispatch({ type: "stageProgress", fraction }),
    completeStage: () => dispatch({ type: "completeStage" }),
    reportVideoSize: (info) => dispatch({ type: "videoSize", ...info }),
  });

  const isRunning = progress.status === "running";

  const run = useCallback(
    async (
      runner: VideoUploadRunner<T>,
      opts?: { onSuccess?: (value: T) => void },
    ) => {
      runnerRef.current = runner;
      if (opts?.onSuccess) onSuccessRef.current = opts.onSuccess;
      dispatch({ type: "start" });
      try {
        const result = await runner(reporterRef.current);
        if (result.ok === true) {
          dispatch({ type: "succeed" });
          onSuccessRef.current?.(result.value);
        } else if (result.ok === false) {
          dispatch({ type: "fail", error: result.error });
        }
        return result;
      } catch (err) {
        const error =
          err instanceof Error && err.message
            ? err.message
            : "Something went wrong. Please try again.";
        dispatch({ type: "fail", error });
        return { ok: false as const, error };
      }
    },
    [dispatch],
  );

  const retry = useCallback(() => {
    const runner = runnerRef.current;
    if (runner) void run(runner);
  }, [run]);

  const reset = useCallback(() => {
    dispatch({ type: "reset" });
  }, [dispatch]);

  // Keep the estimate moving between real progress updates.
  useEffect(() => {
    if (!isRunning) return;
    const id = window.setInterval(() => {
      dispatch({ type: "tick", elapsedMs: TICK_MS });
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [isRunning, dispatch]);

  const pushGuard = useCallback(() => {
    window.history.pushState(
      { rcUploadGuard: guardIdRef.current },
      "",
      window.location.href,
    );
    guardPushedRef.current = true;
  }, []);

  const consumeGuard = useCallback(() => {
    if (!guardPushedRef.current) return;
    guardPushedRef.current = false;
    const state = window.history.state as { rcUploadGuard?: unknown } | null;
    if (state?.rcUploadGuard === guardIdRef.current) {
      selfConsumeRef.current = true;
      window.history.back();
    }
  }, []);

  const openLeavePrompt = useCallback((pending: PendingLeave) => {
    pendingLeaveRef.current = pending;
    setLeavePromptOpen(true);
  }, []);

  const cancelLeave = useCallback(() => {
    pendingLeaveRef.current = null;
    setLeavePromptOpen(false);
  }, []);

  const confirmLeave = useCallback(() => {
    const pending = pendingLeaveRef.current;
    pendingLeaveRef.current = null;
    setLeavePromptOpen(false);
    if (!pending) return;
    if (pending.type === "href") {
      consumeGuard();
      navigate(pending.href);
    } else if (pending.type === "host") {
      consumeGuard();
      pending.close();
    } else {
      // Back: consume the guard entry, then go back for real. The
      // second popstate is ignored because the guard is consumed.
      consumeGuard();
      window.history.back();
    }
  }, [consumeGuard, navigate]);

  const guardClose = useCallback(
    (close: () => void): boolean => {
      if (progressRef.current.status !== "running") return false;
      openLeavePrompt({ type: "host", close });
      return true;
    },
    [openLeavePrompt],
  );

  // Leave guard: history entry + popstate + link interception +
  // beforeunload, active only while an upload runs.
  useEffect(() => {
    if (!isRunning) return;
    pushGuard();

    const onPop = () => {
      if (selfConsumeRef.current) {
        selfConsumeRef.current = false;
        return;
      }
      if (!guardPushedRef.current) return;
      // The user pressed back past the guard. Re-arm it immediately
      // so a second back press is also intercepted, then ask.
      guardPushedRef.current = false;
      pushGuard();
      openLeavePrompt({ type: "back" });
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") || "";
      if (!href.startsWith("/") || href.startsWith("//")) return;
      if (anchor.getAttribute("target") === "_blank") return;
      const current = window.location.pathname + window.location.search;
      if (href === current) return;
      e.preventDefault();
      e.stopPropagation();
      openLeavePrompt({ type: "href", href });
    };

    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      // Upload finished or failed: remove the guard entry so back
      // behaves normally again (unless the host already navigated).
      consumeGuard();
    };
  }, [isRunning, pushGuard, consumeGuard, openLeavePrompt]);

  return {
    progress,
    isRunning,
    run,
    retry,
    reset,
    leavePromptOpen,
    confirmLeave,
    cancelLeave,
    guardClose,
  };
}
