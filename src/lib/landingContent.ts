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
    a: "A CV and one interview give both sides too little real information. A short video shows the real person and the real workplace first. Reelcruiter keeps the decision human.",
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
 * Rewritten 2026-12-27 with Muhammad: his real history, generic
 * hospitality wording (no former employer identity), no current
 * job label, and checked real-world hiring research. The point is
 * emotional and fair: neither side is to blame, both sides decide
 * with too little real information. Only about the first quarter
 * shows before "Read more" so the page stays light.
 */
export const LANDING_FOUNDER_STORY = {
  heading: "Why I built Reelcruiter",
  visibleParagraphs: [
    "I am Muhammad Abbas. I am not from the tech world. For ten years, I worked in hospitality in London. I started as a team member and became HR and Operations Manager. I hired people, trained teams, and dealt with difficult customers almost every day.",
    "I saw some people with a better-looking CV interview very well and get hired, then struggle with the real work. When that happens, the manager has to start again, the team works extra shifts, customers wait longer, and everyone feels the pressure.",
    "Looking back now, I know I probably rejected good and reliable people because their CV looked weaker, or because they were nervous and not good at selling themselves in an interview. I did not see it then. As a manager, I only had the CV and the interview in front of me, so I had a reason to choose someone else. But for the person rejected, it can mean another month worrying about rent, bills, food, and whether they are good enough.",
  ],
  moreParagraphs: [
    "Some people even accepted the job and then never showed up for work. Later, they told me they thought our workplace would not be a good fit for them. But our team was friendly, and we often went out together, including me. That was not really their mistake either. They knew very little about us, so they judged the atmosphere they saw at the interview. And that is often the worst time to judge a workplace, because the company is short-staffed, everyone is rushed, and the manager is under pressure. If Reelcruiter had existed then, we could have shown our workplace, our team, and how we worked on a normal day before they decided it was not for them.",
    "Then I moved to Amsterdam and had to start again. In one hotel interview, I felt so much pressure that I tried to give the answers they wanted instead of being myself. I messed up, and they refused me. I knew I could do that job, but they never saw the real me.",
    "That rejection made me think about my own years as a manager. How many good people did I let go because their CV did not look strong enough, or because they were nervous in the interview? Some of them could have been better than the people I hired.",
    "This is not only my story. One study of more than 20,000 new hires found that 46% were considered failed hires within 18 months, mostly because of attitude, motivation, and fit, not technical skill. Employers also know good people are being missed. In one Harvard Business School and Accenture survey, 88% of employers using recruiting software believed qualified candidates were filtered out for not matching the exact job description. Candidates are judging employers too. Workplace atmosphere is one of the biggest reasons people choose or refuse a job, and some people accept an offer and still do not show up on the first day.",
    "Behind those numbers are real lives. A manager is short-staffed again. A team is tired. A candidate is checking their phone, waiting for an answer that never comes. A new person in a new country is trying to prove themselves, but their CV cannot show their character, their energy, or how they treat people.",
    "Today, I work full time and build Reelcruiter in my free time. That is why Reelcruiter is important. This problem is not always someone’s mistake. Both sides are making big decisions with too little real information. Reelcruiter makes hiring clearer and easier: job seekers can show who they really are in a short video before the interview, and employers can show their job, their workplace, and their team before someone applies. No one has to guess as much. The decision stays human, but both sides can meet the real person and the real place first.",
  ],
  sources:
    "Sources: Leadership IQ study of more than 20,000 new hires; Harvard Business School and Accenture survey of employers using recruiting software.",
  readMoreLabel: "Read more",
  readLessLabel: "Read less",
  signoff: "Muhammad Abbas, Founder of Reelcruiter",
} as const;

/**
 * The same founder-story core, short, for the existing About page.
 * Muhammad 2026-12-27: "The core of the story should be the same
 * everywhere." Full story lives only on the landing Read more;
 * this short version and the one line below carry the same core
 * to places that already talk about Reelcruiter. Never in the
 * welcome email.
 */
export const FOUNDER_STORY_SHORT = {
  heading: "Why I built Reelcruiter",
  paragraphs: [
    "I am Muhammad Abbas. For ten years, I worked in hospitality in London and hired people as HR and Operations Manager. I saw people with a better-looking CV interview very well, get hired, then struggle with the real work. I also saw candidates judge our workplace from the atmosphere at the interview, often the worst time because we were short-staffed, and some accepted the job and never showed up.",
    "Then I moved to Amsterdam, messed up a hotel interview under pressure, and was refused. That made me realise I had probably let good people go myself. It is not always anyone’s mistake. Both sides are making big decisions with too little real information.",
    "That is why Reelcruiter is important. Job seekers show who they really are in a short video before the interview. Employers show their job, their workplace, and their team before someone applies. The decision stays human, but both sides meet the real person and the real place first.",
  ],
  signoff: "Muhammad Abbas, Founder of Reelcruiter",
} as const;

/** One-line core for places that already explain Reelcruiter briefly. */
export const REELCRUITER_CORE_LINE =
  "Both sides decide with more than a CV and one interview, so neither side has to guess who the other really is.";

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
    ...LANDING_FOUNDER_STORY.visibleParagraphs,
    ...LANDING_FOUNDER_STORY.moreParagraphs,
    LANDING_FOUNDER_STORY.sources,
    LANDING_FOUNDER_STORY.readMoreLabel,
    LANDING_FOUNDER_STORY.readLessLabel,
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

/**
 * Words a visitor sees before tapping "Read more": everything
 * except the expanded founder-story paragraphs and sources.
 */
export function landingVisibleWordCount(): number {
  const hidden = new Set<string>([
    ...LANDING_FOUNDER_STORY.moreParagraphs,
    LANDING_FOUNDER_STORY.sources,
    LANDING_FOUNDER_STORY.readLessLabel,
  ]);
  return landingCopyStrings()
    .filter((s) => !hidden.has(s))
    .reduce((sum, s) => sum + countWords(s), 0);
}
