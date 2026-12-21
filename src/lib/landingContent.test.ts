import { describe, expect, it } from "vitest";
import {
  EXAMPLE_VIDEO_LABEL,
  LANDING_DEMOS,
  LANDING_FAQS,
  LANDING_HERO,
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

  it("has exactly the 4 spec FAQ questions", () => {
    expect(LANDING_FAQS.map((f) => f.q)).toEqual([
      "Is it free?",
      "Do I have to record a video?",
      "Who sees my CV?",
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
    // CV preview model (2026-12-20): signed-in employers see the CV
    // with contact details hidden; applying shows the full CV;
    // withdrawal or rejection hides them again; signed-out visitors
    // see no CV.
    expect(byQ["Who sees my CV?"]).toMatch(/people can read your CV/i);
    expect(byQ["Who sees my CV?"]).toMatch(/contact details hidden/i);
    expect(byQ["Who sees my CV?"]).toMatch(/applying shows your full CV/i);
    expect(byQ["Who sees my CV?"]).toMatch(/withdrawal or rejection/i);
    expect(byQ["Who sees my CV?"]).toMatch(/signed-out visitors see no CV/i);
    expect(byQ["Who sees my CV?"]).not.toMatch(/only employers you apply to/i);
    // Step 1.4: deletion lives in Settings.
    expect(byQ["How do I delete my account?"]).toMatch(/Settings/);
  });

  it("keeps every FAQ answer to one or two short sentences", () => {
    for (const faq of LANDING_FAQS) {
      expect(countWords(faq.a)).toBeLessThanOrEqual(25);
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
    expect(countWords(LANDING_HERO.headline)).toBeLessThanOrEqual(8);
    // Mixed wording approved by Muhammad on 2026-12-20: the original
    // subline plus the CV contrast pair, 21 words in three sentences.
    expect(countWords(LANDING_HERO.subtext)).toBeLessThanOrEqual(21);
    expect(LANDING_HERO.subtext).toContain(
      "Show employers who you are, even before the first interview.",
    );
    expect(LANDING_HERO.subtext).toContain("A CV can hide a great hire.");
    expect(LANDING_HERO.subtext).toContain("A 30-second video cannot.");
    expect(LANDING_HERO.ctaHref).toBe("/signup");
  });

  it("employer demo carries the shortlist benefit line", () => {
    const employer = LANDING_DEMOS.find((d) => d.id === "employer");
    expect(employer?.caption).toBe(
      "See personality before the first interview, and waste less time on the wrong shortlist.",
    );
  });

  it("keeps total landing copy short (spec: cut text by at least half)", () => {
    // The pre-3.5 page carried several hundred words of body copy
    // (problem cards, benefit lists, testimonials, 6 FAQs).
    // 175 after the approved 2026-12-20 hero and employer wording;
    // 184 after the 2026-12-21 CV-model FAQ correction; still far
    // below the pre-3.5 page.
    expect(landingWordCount()).toBeLessThanOrEqual(185);
  });

  it("contains no invented stats or testimonial-style claims", () => {
    const all = landingCopyStrings().join(" ");
    expect(all).not.toMatch(/\d+\s*%/);
    expect(all).not.toMatch(/\b(thousands|millions|hundreds of)\b/i);
    expect(all).not.toMatch(/"/);
  });
});
