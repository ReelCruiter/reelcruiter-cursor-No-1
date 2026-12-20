/**
 * Registers the service worker and keeps it current.
 *
 * Update flow: the worker calls skipWaiting and clients.claim,
 * so a new version takes over as soon as it installs. When
 * control passes to a new worker we reload the page exactly
 * once, so nobody keeps running stale code after a deploy.
 * The first ever install also fires controllerchange, but
 * there is no old code to replace then, so it never reloads.
 * A sessionStorage flag guards against reload loops.
 */

const RELOADED_KEY = "reelcruiter:sw-reloaded";

export function shouldReloadOnControllerChange(input: {
  hadController: boolean;
  alreadyReloaded: boolean;
}): boolean {
  return input.hadController && !input.alreadyReloaded;
}

const UPDATE_CHECK_THROTTLE_MS = 60_000;

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;

  const hadController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    let alreadyReloaded = false;
    try {
      alreadyReloaded = sessionStorage.getItem(RELOADED_KEY) === "1";
    } catch {
      /* storage unavailable: fall through to the hadController check */
    }
    if (!shouldReloadOnControllerChange({ hadController, alreadyReloaded })) {
      return;
    }
    try {
      sessionStorage.setItem(RELOADED_KEY, "1");
    } catch {
      /* ignore */
    }
    window.location.reload();
  });

  navigator.serviceWorker
    .register("/sw.js")
    .then((registration) => {
      let lastCheck = Date.now();
      const checkForUpdate = () => {
        if (Date.now() - lastCheck < UPDATE_CHECK_THROTTLE_MS) return;
        lastCheck = Date.now();
        void registration.update().catch(() => undefined);
      };
      window.addEventListener("focus", checkForUpdate);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") checkForUpdate();
      });
      window.setInterval(checkForUpdate, 60 * 60 * 1000);
    })
    .catch(() => {
      /* The app works without a worker; install just will not be offered. */
    });
}
