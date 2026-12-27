import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  conversationModeForUser,
  conversationVisibleInMode,
  countUnreadForMode,
  participantModesFor,
} from "./conversationModes";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

// A as employer talking to B as job seeker.
const employerThread = {
  id: "conv-employer",
  user1_id: A,
  user2_id: B,
  role_context: "hiring" as const,
  user1_mode: "hiring" as const,
  user2_mode: "job_seeker" as const,
};
// Same two people, reversed sides: A as job seeker, B as employer.
const seekerThread = {
  id: "conv-seeker",
  user1_id: A,
  user2_id: B,
  role_context: "job_seeker" as const,
  user1_mode: "job_seeker" as const,
  user2_mode: "hiring" as const,
};

describe("participant modes (separate inboxes, Muhammad 2026-12-27)", () => {
  it("attaches modes to the ordered pair from either direction", () => {
    expect(participantModesFor(A, "hiring", B)).toEqual({
      user1_mode: "hiring",
      user2_mode: "job_seeker",
    });
    expect(participantModesFor(B, "job_seeker", A, "hiring")).toEqual({
      user1_mode: "hiring",
      user2_mode: "job_seeker",
    });
    expect(participantModesFor(A, "job_seeker", B)).toEqual({
      user1_mode: "job_seeker",
      user2_mode: "hiring",
    });
  });

  it("same pair has two threads, one per side for each person", () => {
    expect(conversationVisibleInMode(employerThread, A, "hiring")).toBe(true);
    expect(conversationVisibleInMode(employerThread, A, "job_seeker")).toBe(false);
    expect(conversationVisibleInMode(seekerThread, A, "job_seeker")).toBe(true);
    expect(conversationVisibleInMode(seekerThread, A, "hiring")).toBe(false);
    expect(conversationVisibleInMode(employerThread, B, "job_seeker")).toBe(true);
    expect(conversationVisibleInMode(employerThread, B, "hiring")).toBe(false);
    expect(conversationVisibleInMode(seekerThread, B, "hiring")).toBe(true);
    expect(conversationVisibleInMode(seekerThread, B, "job_seeker")).toBe(false);
  });

  it("unread badge counts only the current side", () => {
    const unread = ["conv-employer", "conv-employer", "conv-seeker"];
    const convs = [employerThread, seekerThread];
    expect(countUnreadForMode(unread, convs, A, "hiring")).toBe(2);
    expect(countUnreadForMode(unread, convs, A, "job_seeker")).toBe(1);
    expect(countUnreadForMode(unread, convs, B, "job_seeker")).toBe(2);
    expect(countUnreadForMode(unread, convs, B, "hiring")).toBe(1);
  });

  it("legacy rows infer initiator side and recipient opposite", () => {
    const legacy = {
      id: "conv-legacy",
      user1_id: A,
      user2_id: B,
      role_context: "job_seeker" as const,
      user1_mode: null,
      user2_mode: null,
    };
    // A sent first as a job seeker; B receives as employer.
    expect(conversationModeForUser(legacy, A, A)).toBe("job_seeker");
    expect(conversationModeForUser(legacy, B, A)).toBe("hiring");
    expect(conversationVisibleInMode(legacy, A, "hiring", A)).toBe(false);
    expect(conversationVisibleInMode(legacy, B, "job_seeker", A)).toBe(false);
    // Without the initiator, never guess a side.
    expect(conversationModeForUser(legacy, A)).toBeNull();
    expect(conversationVisibleInMode(legacy, A, "job_seeker")).toBe(false);
  });
});

describe("participant-mode migration", () => {
  const sql = readFileSync(
    "supabase/migrations/20261227103000_conversation_participant_modes.sql",
    "utf8",
  );

  it("backfills from first sender, applications and invites", () => {
    expect(sql).toContain("DISTINCT ON (conversation_id)");
    expect(sql).toContain("public.job_applications");
    expect(sql).toContain("public.job_invites");
    expect(sql).toContain("ALTER COLUMN user1_mode SET NOT NULL");
  });

  it("allows same pair in both side pairings, deletes nothing", () => {
    expect(sql).toContain(
      "UNIQUE (user1_id, user2_id, user1_mode, user2_mode)",
    );
    expect(sql).not.toMatch(/DELETE FROM public\.(messages|conversations)/);
  });

  it("stamps message alerts with the recipient participant mode", () => {
    expect(sql).toContain("WHEN user1_id = NEW.recipient_id THEN user1_mode");
    expect(sql).toContain("WHEN user2_id = NEW.recipient_id THEN user2_mode");
  });
});

describe("inbox wiring", () => {
  const messaging = readFileSync("src/lib/messaging.ts", "utf8");
  const messagesPage = readFileSync("src/pages/Messages.tsx", "utf8");

  it("inbox and badge filter by current side", () => {
    expect(messaging).toContain("conversationVisibleInMode(c, uid, mode");
    expect(messaging).toContain("countUnreadForMode(");
    expect(messagesPage).toContain("useConversations(mode)");
  });

  it("opening a chat never falls back to the other side thread", () => {
    expect(messaging).not.toContain("unread?.[0]?.conversation_id");
    expect(messaging).toContain("never merge or fall back to the");
  });

  it("wrong-side deep link prompts to switch instead of showing the chat", () => {
    expect(messagesPage).toContain("Employer messages and job seeker messages are separate");
    expect(messagesPage).toMatch(/wrongMode \? null : selectedId/);
  });
});
