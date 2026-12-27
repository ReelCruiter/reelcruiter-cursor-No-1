import type { UserMode } from "./userMode";

export interface ConversationModeRow {
  id: string;
  user1_id: string;
  user2_id: string;
  role_context: UserMode;
  user1_mode?: UserMode | null;
  user2_mode?: UserMode | null;
}

export const oppositeMode = (mode: UserMode): UserMode =>
  mode === "hiring" ? "job_seeker" : "hiring";

/** Modes attached to the ordered participant pair. */
export function participantModesFor(
  currentUserId: string,
  currentMode: UserMode,
  otherUserId: string,
  otherMode: UserMode = oppositeMode(currentMode),
): { user1_mode: UserMode; user2_mode: UserMode } {
  return currentUserId < otherUserId
    ? { user1_mode: currentMode, user2_mode: otherMode }
    : { user1_mode: otherMode, user2_mode: currentMode };
}

/**
 * The side a conversation belongs to for one participant.
 * Legacy rows (before participant modes) stored only the
 * initiator side in role_context, so the other participant is
 * inferred as the opposite side. New rows are exact.
 */
export function conversationModeForUser(
  conv: Pick<ConversationModeRow, "user1_id" | "user2_id" | "role_context" | "user1_mode" | "user2_mode">,
  userId: string,
  initiatorId?: string | null,
): UserMode | null {
  if (conv.user1_id === userId && conv.user1_mode) return conv.user1_mode;
  if (conv.user2_id === userId && conv.user2_mode) return conv.user2_mode;
  if (conv.user1_id !== userId && conv.user2_id !== userId) return null;
  // Legacy rows: role_context was the initiator side. With the
  // first sender known, the initiator keeps that side and the
  // recipient gets the opposite side, matching the migration
  // backfill. Without it, do not guess.
  if (initiatorId === userId) return conv.role_context;
  if (initiatorId) return oppositeMode(conv.role_context);
  return null;
}

export function conversationVisibleInMode(
  conv: Pick<ConversationModeRow, "user1_id" | "user2_id" | "role_context" | "user1_mode" | "user2_mode">,
  userId: string,
  mode: UserMode,
  initiatorId?: string | null,
): boolean {
  const mine = conversationModeForUser(conv, userId, initiatorId);
  return mine === null ? false : mine === mode;
}

export function countUnreadForMode(
  unreadConversationIds: string[],
  conversations: Array<
    Pick<ConversationModeRow, "id" | "user1_id" | "user2_id" | "role_context" | "user1_mode" | "user2_mode"> & {
      initiatorId?: string | null;
    }
  >,
  userId: string,
  mode: UserMode,
): number {
  const visible = new Set(
    conversations
      .filter((c) => conversationVisibleInMode(c, userId, mode, c.initiatorId))
      .map((c) => c.id),
  );
  return unreadConversationIds.filter((id) => visible.has(id)).length;
}

