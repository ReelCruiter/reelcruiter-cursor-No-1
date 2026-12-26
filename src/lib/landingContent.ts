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
  headline: "Show employers who you are, even before the first interview.",
  subtext:
    "Upload your CV, we build half your profile, add a thirty second video. Managers meet the real you, not just your last job title.",
  ctaLabel: "Create free profile",
  ctaHref: "/signup",
} as const;

export interface LandingStep {
  n: 1 | 2 | 3;
  title: string;
  line: string;
}

export const LANDING_STEPS: LandingStep[] = [
  { n: 1, title: "Create profile", line: "Upload your CV. We build half your profile." },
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
      "Show your job and your workplace. Candidates meet you before they apply.",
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
    a: "Others see your CV without phone and email. Only an employer you apply to sees your full CV with contact details.",
  },
  {
    q: "Why video?",
    a: "CVs all look similar now, and AI often chooses for the manager. A video is different. A real person from the team watches it and decides who fits. Reelcruiter keeps the decision human.",
  },
  {
    q: "Can I share my profile?",
    a: "Yes. Send your Reelcruiter profile link to any company or job seeker, on any platform. One link carries your video, your experience and who you are.",
  },
  {
    q: "How do I delete my account?",
    a: "In Settings → Delete account. We delete your account and personal data.",
  },
];

/**
 * Founder story. Landing only, never welcome email.
 * Expanded 2026-12-26 at Muhammad's request: the short version did
 * not explain the story. Plain English, his real history only.
 */
export const LANDING_FOUNDER_STORY = {
  heading: "Why I built Reelcruiter",
  paragraphs: [
    "For ten years in London I worked in a bakery cafe, from team member to HR and Operations Manager. I hired many people, handled difficult customers again and again, and trained my team what to do when a customer was upset.",
    "Then I moved to Amsterdam and looked for work myself. I interviewed for a hotel shift manager job. I felt pressure. I tried to give answers I thought they wanted, instead of being myself. I messed up some answers, and they refused me.",
    "Maybe I was not the right fit. But I knew I could do that job. I have also seen people interview well, get hired, then fail in one real situation at work.",
    "That is why I built Reelcruiter. A CV can hide a good person. Candidates show who they really are on a short video, before any interview. The manager meets the real person first. So one nervous interview does not hide a good hire.",
  ],
  signoff: "Muhammad Abbas, Founder of Reelcruiter",
} as const;

export const LANDING_FINAL_CTA = {
  headline: "Save time on both sides.",
  line: "You already know each other before you meet, so you may not need multiple interviews.",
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
    LANDING_FOUNDER_STORY.heading,
    ...LANDING_FOUNDER_STORY.paragraphs,
    LANDING_FOUNDER_STORY.signoff,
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
