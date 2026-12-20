import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useFollow } from "@/lib/follows";

/**
 * Regression: two useFollow instances for the same user (the
 * public profile page plus the invite dialog) subscribed to
 * the same realtime channel topic. supabase-js returns the
 * existing channel for a duplicate topic and throws when
 * postgres_changes callbacks are added after subscribe(),
 * which crashed every public candidate profile into the
 * error boundary. Each hook instance must use its own topic,
 * and a subscription failure must never throw.
 */

const channels: { topic: string; subscribed: boolean }[] = [];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: (topic: string) => {
      const realtimeTopic = `realtime:${topic}`;
      const existing = channels.find((c) => c.topic === realtimeTopic);
      const record = existing ?? { topic: realtimeTopic, subscribed: false };
      if (!existing) channels.push(record);
      const chan = {
        on: () => {
          if (record.subscribed) {
            throw new Error(
              `cannot add \`postgres_changes\` callbacks for ${realtimeTopic} after \`subscribe()\`.`,
            );
          }
          return chan;
        },
        subscribe: () => {
          record.subscribed = true;
          return chan;
        },
      };
      return chan;
    },
    removeChannel: async () => undefined,
    from: () => ({
      select: () => {
        const chain: Record<string, unknown> = {
          eq: () => chain,
          maybeSingle: async () => ({ data: null }),
          then: (resolve: (v: { count: number; data: null }) => void) =>
            resolve({ count: 0, data: null }),
        };
        return chain;
      },
    }),
    auth: {
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => undefined } },
      }),
      getSession: async () => ({ data: { session: null } }),
      getUser: async () => ({ data: { user: null } }),
    },
  },
}));

vi.mock("@/lib/authCache", () => ({
  awaitCurrentUserId: async () => "viewer-1",
}));

describe("useFollow realtime subscription", () => {
  it("two instances for the same user do not throw", () => {
    channels.length = 0;
    expect(() => {
      renderHook(() => useFollow("candidate-1"));
      renderHook(() => useFollow("candidate-1"));
    }).not.toThrow();
    // Each instance owns a distinct channel topic.
    expect(channels.length).toBe(2);
    expect(channels[0].topic).not.toBe(channels[1].topic);
  });
});
