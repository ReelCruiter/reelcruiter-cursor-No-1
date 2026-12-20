/**
 * Which face the post detail page shows (Muhammad, 2026-12-20).
 *
 * The page used to render "Post not found" whenever the post
 * was absent, including the moments before the fetch finished,
 * so opening a job link flashed a not-found message before
 * the job appeared. The not-found face is only honest once
 * the fetch for this exact id has settled with no post: while
 * it is in flight (cold load, or the feed cache being replaced
 * during a mode-switch landing) the page shows a loading
 * skeleton instead.
 */
export type PostDetailView = "loading" | "missing" | "ready";

export function resolvePostDetailView(input: {
  hasPost: boolean;
  fetchSettledForId: string | null;
  id: string | undefined;
}): PostDetailView {
  if (input.hasPost) return "ready";
  if (input.id && input.fetchSettledForId === input.id) return "missing";
  return "loading";
}
