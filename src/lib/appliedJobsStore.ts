import { create } from "zustand";
import { supabase } from "@/integrations/supabase/client";
import { withApplied, withApplicationStatus } from "./appliedJobs";
import type { ApplicationStatus } from "./applications";

/**
 * Step 3.1: single source of truth for "have I applied to this job?".
 * Step 3.3b: also tracks each application's status, so a rejected
 * candidate sees "Not selected · Apply again" everywhere instead of
 * "Applied".
 *
 * Every card and the post page read from this store, so applying,
 * withdrawing or re-applying in one place updates the state
 * everywhere at once.
 */

interface AppliedJobsState {
  appliedIds: Set<string>;
  statusByPostId: Record<string, ApplicationStatus>;
  /** User the current set was loaded for (null = not loaded / signed out). */
  hydratedFor: string | null;
  hydrate: (userId: string | null) => Promise<void>;
  setApplied: (postId: string, applied: boolean) => void;
  setStatus: (postId: string, status: ApplicationStatus | null) => void;
}

export const useAppliedJobsStore = create<AppliedJobsState>((set, get) => ({
  appliedIds: new Set<string>(),
  statusByPostId: {},
  hydratedFor: null,

  hydrate: async (userId) => {
    if (!userId) {
      if (get().hydratedFor !== null)
        set({ appliedIds: new Set(), statusByPostId: {}, hydratedFor: null });
      return;
    }
    if (get().hydratedFor === userId) return;
    const { data, error } = await supabase
      .from("job_applications")
      .select("post_id, status")
      .eq("applicant_id", userId);
    if (error) return; // keep whatever we have; a later hydrate can retry
    const rows = (data ?? []) as { post_id: string; status: ApplicationStatus | null }[];
    set({
      appliedIds: new Set(rows.map((r) => r.post_id)),
      statusByPostId: Object.fromEntries(
        rows.map((r) => [r.post_id, (r.status ?? "new") as ApplicationStatus])
      ),
      hydratedFor: userId,
    });
  },

  setApplied: (postId, applied) =>
    set((s) => ({
      appliedIds: withApplied(s.appliedIds, postId, applied),
      statusByPostId: withApplicationStatus(
        s.statusByPostId,
        postId,
        applied ? s.statusByPostId[postId] ?? "new" : null
      ),
    })),

  setStatus: (postId, status) =>
    set((s) => ({
      appliedIds: withApplied(s.appliedIds, postId, status !== null),
      statusByPostId: withApplicationStatus(s.statusByPostId, postId, status),
    })),
}));
