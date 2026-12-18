/**
 * Step 3.1: pure helpers for the shared Applied-state set.
 * Kept separate from the store so they can be unit-tested without
 * pulling in the Supabase client.
 */

/** Return a new set with `postId` added/removed (original untouched). */
export function withApplied(
  ids: ReadonlySet<string>,
  postId: string,
  applied: boolean
): Set<string> {
  const next = new Set(ids);
  if (applied) next.add(postId);
  else next.delete(postId);
  return next;
}

/** Has the user applied to this post? */
export function selectHasApplied(
  state: { appliedIds: ReadonlySet<string> },
  postId: string
): boolean {
  return state.appliedIds.has(postId);
}
