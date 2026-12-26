import { describe, expect, it } from "vitest";
import {
  EXAMPLE_VIDEO_LABEL,
  LANDING_DEMOS,
  LANDING_FAQS,
  LANDING_HERO,
  LANDING_FINAL_CTA,
  LANDING_FOUNDER_STORY,
  LANDING_HERO_DEMO,
  LANDING_STEPS,
  countWords,
  landingCopyStrings,
  landingWordCount,
} from "./landingContent";

describe("landing content (Step 3.5)", () => {
  it("uses no em-dashes in visitor-facing copy (plain punctuation only)", () => {
    for (const s of landingCopyStrings()) {
      expect(s).not.toContain("—");
      expect(s).not.toContain("–");
    }
  });

  it("has exactly the 6 approved FAQ questions", () => {
    expect(LANDING_FAQS.map((f) => f.q)).toEqual([
      "Is it free?",
      "Do I have to record a video?",
      "Who sees my CV?",
      "Why video?",
      "Can I share my profile?",
      "How do I delete my account?",
    ]);
  });

  it("FAQ answers match live product/legal facts", () => {
    const byQ = Object.fromEntries(LANDING_FAQS.map((f) => [f.q, f.a]));
    // Free during the pilot (monetisation plan: free pilot first).
    expect(byQ["Is it free?"]).toMatch(/free/i);
    expect(byQ["Is it free?"]).toMatch(/pilot/i);
    // Video is optional; sign-up is CV-first.
    expect(byQ["Do I have to record a video?"]).toMatch(/optional/i);
    expect(byQ["Do I have to record a video?"]).toMatch(/CV/);
    // Muhammad approved this exact CV visibility wording
    // 2026-12-26. Withdrawal and signed-out details stay in Privacy.
    expect(byQ["Who sees my CV?"]).toBe("Others see your CV without phone and email. Only an employer you apply to sees your full CV with contact details.");
    
    
    expect(byQ["Who sees my CV?"]).not.toMatch(/only employers you apply to/i);
    // Step 1.4: deletion lives in Settings.
    expect(byQ["How do I delete my account?"]).toMatch(/Settings/);
  });

  it("keeps every FAQ answer to one or two short sentences", () => {
    for (const faq of LANDING_FAQS) {
      expect(countWords(faq.a)).toBeLessThanOrEqual(35);
    }
  });

  it("has the 3 spec steps in order", () => {
    expect(LANDING_STEPS.map((s) => s.title)).toEqual([
      "Create profile",
      "Record video",
      "Get replies",
    ]);
  });

  it("has two short demo clips, each labelled as an example", () => {
    expect(LANDING_DEMOS).toHaveLength(2);
    expect(LANDING_DEMOS.map((d) => d.audience)).toEqual([
      "For job seekers",
      "For employers",
    ]);
    for (const demo of LANDING_DEMOS) {
      expect(demo.durationSeconds).toBeLessThanOrEqual(30);
      expect(demo.src).toMatch(/^\/videos\/.+\.mp4$/);
      expect(demo.poster).toMatch(/^\/videos\/.+-poster\.jpg$/);
    }
    expect(EXAMPLE_VIDEO_LABEL).toBe("Example video");
    // Hero uses the job-seeker intro example.
    expect(LANDING_HERO_DEMO.id).toBe("job-seeker");
  });

  it("hero is one headline, one subtext, one sign-up CTA", () => {
    // Official wording approved 2026-12-26: no implied guarantee.
    expect(LANDING_HERO.headline).toBe(
      "Show employers who you are, even before the first interview.",
    );
    expect(LANDING_HERO.subtext).toBe(
      "Upload your CV, we build half your profile, add a thirty second video. Managers meet the real you, not just your last job title.",
    );
    expect(LANDING_STEPS[0].line).toBe("Upload your CV. We build half your profile.");
    expect(LANDING_HERO.ctaHref).toBe("/signup");
  });

  it("carries the approved founder story and time-saving final CTA", () => {
    // Expanded 2026-12-26: Muhammad said the short version did not
    // explain the story. Specifics must stay: London manager who
    // hired people, then job seeker refused after a pressured
    // interview, then video before interview.
    const story = LANDING_FOUNDER_STORY.paragraphs.join(" ");
    expect(story).toContain("ten years in London");
    expect(story).toContain("HR and Operations Manager");
    expect(story).toContain("I hired many people");
    expect(story).toContain("moved to Amsterdam and looked for work myself");
    expect(story).toContain("hotel shift manager job");
    expect(story).toContain("instead of being myself");
    expect(story).toContain("they refused me");
    expect(story).toContain("A CV can hide a good person");
    expect(story).toContain("before any interview");
    expect(story).toContain("one nervous interview does not hide a good hire");
    expect(LANDING_FOUNDER_STORY.signoff).toBe("Muhammad Abbas, Founder of Reelcruiter");
    expect(LANDING_FINAL_CTA.headline).toBe("Save time on both sides.");
    expect(LANDING_FINAL_CTA.line).toContain("may not need multiple interviews");
    const byQ = Object.fromEntries(LANDING_FAQS.map((f) => [f.q, f.a]));
    expect(byQ["Why video?"]).toContain("Reelcruiter keeps the decision human.");
    expect(byQ["Can I share my profile?"]).toContain("any platform");
    expect(byQ["Can I share my profile?"]).not.toMatch(/sign up/i);
  });

  it("employer demo caption matches the employer video", () => {
    // The employer clip shows a manager presenting his job and
    // workplace to camera. Muhammad flagged 2026-12-26 that the old
    // caption (watch candidates, invite them) did not match it.
    const employer = LANDING_DEMOS.find((d) => d.id === "employer");
    expect(employer?.caption).toBe(
      "Show your job and your workplace. Candidates meet you before they apply.",
    );
  });

  it("keeps total landing copy short (spec: cut text by at least half)", () => {
    // The pre-3.5 page carried several hundred words of body copy
    // (problem cards, benefit lists, testimonials, 6 FAQs).
    // 2026-12-26 approved official wording adds Why video and
    // share-profile FAQs plus the founder story block. Later that
    // day Muhammad asked for the founder story expanded because
    // people did not get it, adding about 90 words. Still far
    // below the pre-3.5 page.
    expect(landingWordCount()).toBeLessThanOrEqual(430);
  });

  it("contains no invented stats or testimonial-style claims", () => {
    const all = landingCopyStrings().join(" ");
    expect(all).not.toMatch(/\d+\s*%/);
    expect(all).not.toMatch(/\b(thousands|millions|hundreds of)\b/i);
    expect(all).not.toMatch(/"/);
  });
});
