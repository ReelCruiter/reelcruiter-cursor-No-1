import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

import { formatConversationPresence, formatLastActive } from "./presence";

const now = new Date("2026-12-30T09:00:00.000Z").getTime();
const ago = (ms: number) => new Date(now - ms).toISOString();

describe("formatLastActive", () => {
  it("labels profile activity as last active, never last message", () => {
    expect(formatLastActive(ago(11 * 60 * 60 * 1000), now)).toBe("Last active 11 hours ago");
    expect(formatLastActive(ago(60 * 60 * 1000), now)).toBe("Last active 1 hour ago");
    expect(formatLastActive(ago(24 * 60 * 60 * 1000), now)).toBe("Last active 1 day ago");
  });

  it("uses active now only for recent profile activity", () => {
    expect(formatLastActive(ago(2 * 60 * 1000), now)).toBe("Active now");
    expect(formatLastActive(null, now)).toBeNull();
    expect(formatLastActive("not-a-date", now)).toBeNull();
  });
});

describe("formatConversationPresence", () => {
  it("does not invent a message or activity for an empty conversation", () => {
    expect(formatConversationPresence(null, null, now)).toBe("No messages yet");
    expect(formatConversationPresence(null, ago(11 * 60 * 60 * 1000), now)).toBe(
      "Last active 11 hours ago",
    );
  });

  it("hides presence when messages exist but activity is unknown", () => {
    expect(formatConversationPresence("Hello", null, now)).toBeNull();
  });
});
