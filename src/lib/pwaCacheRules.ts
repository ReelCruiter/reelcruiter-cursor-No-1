/**
 * Cache strategy decisions for the ReelCruiter service worker.
 *
 * This module is the testable mirror of the strategy function in
 * public/sw.js (the worker is plain JavaScript and cannot import
 * TypeScript). Keep the two in step: pwaManifest.test.ts asserts
 * the worker still carries the same guard rails.
 *
 * Rules:
 * - Supabase traffic (API, auth, storage, realtime) is never
 *   cached. Stale account data is worse than a network wait.
 * - Page navigations are network-first so a new deploy always
 *   wins, with the cached app shell as the offline fallback.
 * - Hashed build assets under /assets/ are cache-first: their
 *   URL changes with their content, so a cached copy can never
 *   be stale.
 * - Videos and range requests go to the network so playback and
 *   seeking behave exactly as they do without a worker.
 * - Other same-origin files (icons, manifest) are
 *   stale-while-revalidate: instant from cache, refreshed in
 *   the background.
 */

export type CacheStrategy =
  | "network-only"
  | "network-first"
  | "cache-first"
  | "stale-while-revalidate";

export interface CacheDecisionInput {
  method: string;
  url: string;
  mode?: string;
  destination?: string;
  hasRangeHeader?: boolean;
  origin: string;
}

const VIDEO_PATH = /\.(mp4|webm|mov|m4v)$/i;

export function decideCacheStrategy(input: CacheDecisionInput): CacheStrategy {
  if (input.method !== "GET") return "network-only";

  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    return "network-only";
  }

  if (url.hostname.endsWith(".supabase.co")) return "network-only";
  if (input.hasRangeHeader) return "network-only";
  if (url.origin !== input.origin) return "network-only";
  if (url.pathname.startsWith("/auth/")) return "network-only";
  if (input.mode === "navigate") return "network-first";
  if (input.destination === "video" || input.destination === "audio") {
    return "network-only";
  }
  if (VIDEO_PATH.test(url.pathname)) return "network-only";
  if (url.pathname.startsWith("/assets/")) return "cache-first";
  return "stale-while-revalidate";
}
