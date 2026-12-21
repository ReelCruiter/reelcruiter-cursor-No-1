/**
 * Step 3.5 — landing page content.
 *
 * Single source of truth for landing copy so wording stays short,
 * factual and testable. Rules from the Master Fix Plan:
 * - every section is a headline plus at most two short lines;
 * - no invented quotes, numbers or testimonials;
 * - demo clips are labelled "Example video" (they are demonstrations,
 *   not real users);
 * - FAQ answers match the live legal/product facts.
 */

export const LANDING_HERO = {
  badge: "Video-first hiring",
  headline: "Get hired with a 30-second video.",
  subtext:
    "Show employers who you are, even before the first interview. A CV can hide a great hire. A 30-second video cannot.",
  ctaLabel: "Create free profile",
  ctaHref: "/signup",
} as const;

export interface LandingStep {
  n: 1 | 2 | 3;
  title: string;
  line: string;
}

export const LANDING_STEPS: LandingStep[] = [
  { n: 1, title: "Create profile", line: "Add your CV and we draft your About." },
  { n: 2, title: "Record video", line: "30 seconds, from your phone." },
  { n: 3, title: "Get replies", line: "Employers message you directly." },
];

export interface LandingDemo {
  id: "job-seeker" | "employer";
  audience: string;
  caption: string;
  src: string;
  poster: string;
  /** Seconds, from the actual clip files. */
  durationSeconds: number;
}

export const LANDING_DEMOS: LandingDemo[] = [
  {
    id: "job-seeker",
    audience: "For job seekers",
    caption: "A short intro that shows how you come across.",
    src: "/videos/job-seeker-intro.mp4",
    poster: "/videos/job-seeker-intro-poster.jpg",
    durationSeconds: 14,
  },
  {
    id: "employer",
    audience: "For employers",
    caption:
      "See personality before the first interview, and waste less time on the wrong shortlist.",
    src: "/videos/employer-job.mp4",
    poster: "/videos/employer-job-poster.jpg",
    durationSeconds: 12,
  },
];

/** The hero plays the job-seeker demo (spec: "a job seeker intro example"). */
export const LANDING_HERO_DEMO: LandingDemo = LANDING_DEMOS[0];

export const EXAMPLE_VIDEO_LABEL = "Example video";

export interface LandingFaq {
  q: string;
  a: string;
}

export const LANDING_FAQS: LandingFaq[] = [
  {
    q: "Is it free?",
    a: "Yes, it is free for job seekers and employers during our pilot.",
  },
  {
    q: "Do I have to record a video?",
    a: "No. Video is optional. Sign up with your CV and add a video any time.",
  },
  {
    q: "Who sees my CV?",
    a: "People can read your CV, contact details hidden. Applying shows your full CV. Withdrawal or rejection hides them again. Signed-out visitors see no CV.",
  },
  {
    q: "How do I delete my account?",
    a: "In Settings → Delete account. We delete your account and personal data.",
  },
];

export const LANDING_FINAL_CTA = {
  headline: "Ready when you are.",
  line: "Your free profile takes a few minutes.",
  ctaLabel: "Create free profile",
  ctaHref: "/signup",
} as const;

/** Sticky mobile bar label (spec wording). */
export const LANDING_STICKY_CTA_LABEL = "Create free profile";

/** All visitor-facing landing copy, for the "cut text by half" guard test. */
export function landingCopyStrings(): string[] {
  return [
    LANDING_HERO.badge,
    LANDING_HERO.headline,
    LANDING_HERO.subtext,
    LANDING_HERO.ctaLabel,
    ...LANDING_STEPS.flatMap((s) => [s.title, s.line]),
    ...LANDING_DEMOS.flatMap((d) => [d.audience, d.caption, EXAMPLE_VIDEO_LABEL]),
    ...LANDING_FAQS.flatMap((f) => [f.q, f.a]),
    LANDING_FINAL_CTA.headline,
    LANDING_FINAL_CTA.line,
    LANDING_FINAL_CTA.ctaLabel,
  ];
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function landingWordCount(): number {
  return landingCopyStrings().reduce((sum, s) => sum + countWords(s), 0);
}
