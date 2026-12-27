import LegalLayout from "@/components/LegalLayout";
import { FOUNDER_STORY_SHORT } from "@/lib/landingContent";

export default function About() {
  return (
    <LegalLayout title="About Reelcruiter">
      <p>
        Reelcruiter is a video-first hiring platform for customer-facing industries: hospitality,
        retail, sales, healthcare, education, and more.
      </p>
      <p>
        Job seekers create a short video profile so employers can see communication and personality
        before the first interview. Employers share role and workplace videos so candidates understand
        the job and culture early.
      </p>
      <p>
        The platform is free for job seekers and employers. No app download is required. Everything
        works in your mobile browser.
      </p>
      <h2>{FOUNDER_STORY_SHORT.heading}</h2>
      {FOUNDER_STORY_SHORT.paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <p>
        <strong>{FOUNDER_STORY_SHORT.signoff}</strong>
      </p>
    </LegalLayout>
  );
}
