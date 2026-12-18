import { create } from "zustand";
import { supabase } from "@/integrations/supabase/client";
import { withApplied } from "./appliedJobs";

/**
 * Step 3.1: single source of truth for "have I applied to this job?".
 *
 * Every card and the post page read from this store, so applying or
 * withdrawing in one place updates the Applied state everywhere at once
 * (the audit found duplicate cards showing different Applied states
 * because each card kept its own copy).
 */

interface AppliedJobsState {
  appliedIds: Set<string>;
  /** User the current set was loaded for (null = not loaded / signed out). */
  hydratedFor: string | null;
  hydrate: (userId: string | null) => Promise<void>;
  setApplied: (postId: string, applied: boolean) => void;
}

export const useAppliedJobsStore = create<AppliedJobsState>((set, get) => ({
  appliedIds: new Set<string>(),
  hydratedFor: null,

  hydrate: async (userId) => {
    if (!userId) {
      if (get().hydratedFor !== null) set({ appliedIds: new Set(), hydratedFor: null });
      return;
    }
    if (get().hydratedFor === userId) return;
    const { data, error } = await supabase
      .from("job_applications")
      .select("post_id")
      .eq("applicant_id", userId);
    if (error) return; // keep whatever we have; a later hydrate can retry
    set({
      appliedIds: new Set((data ?? []).map((r) => r.post_id as string)),
      hydratedFor: userId,
    });
  },

  setApplied: (postId, applied) =>
    set((s) => ({ appliedIds: withApplied(s.appliedIds, postId, applied) })),
}));
