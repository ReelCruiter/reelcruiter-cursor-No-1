import { lazy, type ComponentType } from "react";

const RELOAD_FLAG = "rc_chunk_reload";

/**
 * Lazy route import that survives stale deployments.
 *
 * After a new deploy, an open tab still holds the old index
 * and asks for chunk files that no longer exist. A plain
 * React.lazy then rejects and the page stays blank until a
 * manual reload. Here the first chunk failure reloads the
 * page once (fetching the fresh index); a second failure is
 * rethrown to the route error boundary instead of looping.
 */
export function lazyWithRetry<T extends ComponentType<unknown>>(
  factory: () => Promise<{ default: T }>,
): ReturnType<typeof lazy<T>> {
  return lazy(async () => {
    try {
      const mod = await factory();
      try {
        sessionStorage.removeItem(RELOAD_FLAG);
      } catch {
        /* storage unavailable: nothing to clear */
      }
      return mod;
    } catch (error) {
      let alreadyRetried = false;
      try {
        alreadyRetried = sessionStorage.getItem(RELOAD_FLAG) === "1";
        if (!alreadyRetried) sessionStorage.setItem(RELOAD_FLAG, "1");
      } catch {
        /* storage unavailable: fall through to the boundary */
      }
      if (!alreadyRetried) {
        window.location.reload();
        // Keep Suspense pending while the reload happens.
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}
