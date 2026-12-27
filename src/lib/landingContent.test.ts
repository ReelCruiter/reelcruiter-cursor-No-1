import { describe, expect, it } from "vitest";
import {
  EXAMPLE_VIDEO_LABEL,
  FOUNDER_STORY_SHORT,
  REELCRUITER_CORE_LINE,
  LANDING_DEMOS,
  LANDING_FAQS,
  LANDING_HERO,
  LANDING_FINAL_CTA,
  LANDING_FOUNDER_STORY,
  LANDING_HERO_DEMO,
  LANDING_STEPS,
  countWords,
  landingCopyStrings,
  landingVisibleWordCount,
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
    // Rewritten with Muhammad 2026-12-27: generic hospitality in
    // London (no former employer identity), no current job label,
    // corrected logic (he only understood his own rejections
    // later), and the fair point that neither side is to blame.
    const visible = LANDING_FOUNDER_STORY.visibleParagraphs.join(" ");
    const more = LANDING_FOUNDER_STORY.moreParagraphs.join(" ");
    const story = `${visible} ${more}`;
    expect(story).toContain("ten years, I worked in hospitality in London");
    expect(story).toContain("HR and Operations Manager");
    expect(story).toContain("I hired people");
    expect(story).toContain("I did not see it then");
    expect(story).toContain("never showed up for work");
    expect(story).toContain("not really their mistake either");
    expect(story).toContain("short-staffed, everyone is rushed");
    expect(story).toContain("moved to Amsterdam and had to start again");
    expect(story).toContain("instead of being myself");
    expect(story).toContain("they refused me");
    expect(story).toContain("That is why Reelcruiter is important");
    expect(story).toContain("not always someone’s mistake");
    expect(story).toContain("too little real information");
    expect(story).toContain("decision stays human");
    // Identity and job-label rules Muhammad set 2026-12-27.
    expect(story).not.toMatch(/bakery|cafe|café/i);
    expect(story).not.toMatch(/warehouse/i);
    expect(story).toContain("I work full time and build Reelcruiter in my free time");
    // Only about the first quarter shows before Read more.
    const visibleWords = countWords(visible);
    const storyWords = countWords(story);
    expect(visibleWords / storyWords).toBeGreaterThan(0.2);
    expect(visibleWords / storyWords).toBeLessThan(0.32);
    expect(LANDING_FOUNDER_STORY.readMoreLabel).toBe("Read more");
    expect(LANDING_FOUNDER_STORY.readLessLabel).toBe("Read less");
    expect(LANDING_FOUNDER_STORY.signoff).toBe("Muhammad Abbas, Founder of Reelcruiter");
    expect(LANDING_FINAL_CTA.headline).toBe("Save time on both sides.");
    expect(LANDING_FINAL_CTA.line).toContain("may not need multiple interviews");
    const byQ = Object.fromEntries(LANDING_FAQS.map((f) => [f.q, f.a]));
    expect(byQ["Why video?"]).toContain("Reelcruiter keeps the decision human.");
    expect(byQ["Can I share my profile?"]).toContain("any platform");
    expect(byQ["Can I share my profile?"]).not.toMatch(/sign up/i);
  });

  it("short core story for About carries the same core as the landing", () => {
    // Muhammad 2026-12-27: same core everywhere, length suited to
    // the place. About gets the short version, other brief places
    // get the one line. Welcome email stays story-free by rule.
    const short = FOUNDER_STORY_SHORT.paragraphs.join(" ");
    expect(short).toContain("ten years");
    expect(short).toContain("hospitality in London");
    expect(short).toContain("better-looking CV");
    expect(short).toContain("short-staffed");
    expect(short).toContain("never showed up");
    expect(short).toContain("moved to Amsterdam");
    expect(short).toContain("probably let good people go");
    expect(short).toContain("not always anyone’s mistake");
    expect(short).toContain("too little real information");
    expect(short).toContain("their workplace, and their team");
    expect(short).toContain("real person and the real place");
    expect(short).toContain("decision stays human");
    expect(short).not.toMatch(/bakery|cafe|café|warehouse/i);
    expect(FOUNDER_STORY_SHORT.signoff).toBe("Muhammad Abbas, Founder of Reelcruiter");
    expect(REELCRUITER_CORE_LINE).toContain("more than a CV and one interview");
    expect(countWords(short)).toBeLessThan(220);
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

  it("keeps the landing copy a visitor sees first short", () => {
    // The founder story is long by Muhammad's choice 2026-12-27,
    // but only about a quarter of it shows before Read more, so
    // the page a visitor first sees stays close to the old size.
    expect(landingVisibleWordCount()).toBeLessThanOrEqual(480);
    // Full copy including the expanded story stays bounded too.
    expect(landingWordCount()).toBeLessThanOrEqual(1000);
  });

  it("contains no invented stats or testimonial-style claims", () => {
    const all = landingCopyStrings().join(" ");
    // The only percentages allowed are the two checked, sourced
    // figures in the founder story, with sources named on page.
    const percentages = all.match(/\d+\s*%/g) ?? [];
    expect(percentages).toEqual(["46%", "88%"]);
    expect(all).toContain("Leadership IQ");
    expect(all).toContain("Harvard Business School and Accenture");
    expect(all).not.toMatch(/\b(thousands|millions|hundreds of)\b/i);
    expect(all).not.toMatch(/"/);
  });
});
