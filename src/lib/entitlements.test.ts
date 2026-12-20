import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EMPLOYER_FEATURES,
  PAYWALL_ENABLED,
  PLAN_FEATURES,
  canUseEmployerFeature,
  chatContactUnlocked,
  employerChatReplyAllowed,
  currentEmployerPlan,
  employerCan,
} from "@/lib/entitlements";

/**
 * Step 4.3: the paywall plumbing must be invisible. While the switch
 * is off, every employer can use every feature, exactly as if no
 * paywall existed.
 */
describe("entitlements (Step 4.3)", () => {
  it("ships with the paywall switched off", () => {
    expect(PAYWALL_ENABLED).toBe(false);
  });

  it("everyone is on the pilot plan, which grants every feature", () => {
    expect(currentEmployerPlan()).toBe("pilot");
    for (const feature of EMPLOYER_FEATURES) {
      expect(PLAN_FEATURES.pilot[feature]).toBe(true);
      expect(canUseEmployerFeature(feature)).toBe(true);
    }
  });

  it("with the paywall off, plan checks always pass", () => {
    for (const feature of EMPLOYER_FEATURES) {
      expect(employerCan("pilot", feature, false)).toBe(true);
      expect(employerCan("paid", feature, false)).toBe(true);
    }
  });

  it("with the paywall on, the pilot plan still grants everything", () => {
    for (const feature of EMPLOYER_FEATURES) {
      expect(employerCan("pilot", feature, true)).toBe(true);
    }
  });

  it("the relevant code paths route through the entitlement check", () => {
    const profileFields = readFileSync("src/lib/profileFields.ts", "utf8");
    expect(profileFields).toContain('canUseEmployerFeature("contactUnlock")');
    expect(profileFields).toContain('recordEmployerUsage("contact_unlocks")');

    const messaging = readFileSync("src/lib/messaging.ts", "utf8");
    expect(messaging).toContain('canUseEmployerFeature("outreachCredits")');
    expect(messaging).toContain('recordEmployerUsage("outreach_sent")');
    // Applicant chat must stay exempt from outreach gating.
    expect(messaging).toContain("hasActiveApplicationFrom");

    const posts = readFileSync("src/lib/posts.ts", "utf8");
    expect(posts).toContain('recordEmployerUsage("jobs_posted")');

    const postDetail = readFileSync("src/pages/PostDetail.tsx", "utf8");
    expect(postDetail).toContain("maskContactDetails(c.content)");
    // Public comments show the neutral privacy note when masking
    // hides something. The note is guidance, not monetisation, and
    // is fine to show while the paywall is off.
    expect(postDetail).toContain("Contact details are hidden here.");
    expect(postDetail).toContain("Send them a direct message to");
    // Only the comment author sees their own text unmasked.
    expect(postDetail).toContain("isMine\n                    ? c.content");

    const messages = readFileSync("src/pages/Messages.tsx", "utf8");
    expect(messages).toContain("chatMessageDisplay(msg.content");
    expect(messages).toContain("chatContactUnlocked()");
    // The unlock notice exists in code but is unreachable while the
    // paywall flag is off, because chatContactUnlocked() is true.
    expect(messages).toContain("Pay to unlock this chat to see contact details.");
  });

  it("chat contact access follows the paywall flag", () => {
    expect(chatContactUnlocked(false)).toBe(true);
    expect(chatContactUnlocked(false, "paid")).toBe(true);
    expect(chatContactUnlocked(true, "pilot")).toBe(true);
  });

  it("covers exactly the six planned employer features", () => {
    expect([...EMPLOYER_FEATURES].sort()).toEqual(
      [
        "advancedFilters",
        "chatReply",
        "contactUnlock",
        "jobBoosts",
        "outreachCredits",
        "teamSeats",
      ].sort()
    );
  });

  it("paid era: the free plan cannot unlock contacts or reply in chat", () => {
    // Paywall on, not paying: posting, applications and reading stay
    // free, but contact details and chat replies are gated.
    expect(employerCan("free", "contactUnlock", true)).toBe(false);
    expect(employerCan("free", "chatReply", true)).toBe(false);
    expect(chatContactUnlocked(true, "free")).toBe(false);
    expect(employerChatReplyAllowed(true, true, "free")).toBe(false);
    // Paywall on, paying: everything opens.
    expect(employerCan("paid", "contactUnlock", true)).toBe(true);
    expect(employerChatReplyAllowed(true, true, "paid")).toBe(true);
    // Paywall off (pilot): the free plan behaves like everyone else.
    expect(employerCan("free", "contactUnlock", false)).toBe(true);
    expect(employerChatReplyAllowed(true, false, "free")).toBe(true);
  });

  it("job seekers always send chat free, in both eras", () => {
    expect(employerChatReplyAllowed(false, true, "free")).toBe(true);
    expect(employerChatReplyAllowed(false, false, "free")).toBe(true);
  });

  it("chat sends route through the reply gate", () => {
    const messaging = readFileSync("src/lib/messaging.ts", "utf8");
    expect(messaging).toContain("employerChatReplyAllowed(");
    expect(messaging).toContain("replyGateError");
  });
});
