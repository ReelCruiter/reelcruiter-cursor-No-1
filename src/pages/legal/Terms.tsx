import LegalLayout from "@/components/LegalLayout";

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-xl font-heading font-bold text-foreground pt-4">{children}</h2>
);

export default function Terms() {
  return (
    <LegalLayout title="Terms of Service">
      <p><strong>Last updated:</strong> 19 December 2026</p>

      <H>The service</H>
      <p>
        Reelcruiter is currently operated by <strong>Muhammad Abbas</strong> as a private
        individual during its pilot phase; business registration details will be added before
        paid services are offered. Reelcruiter is a platform where job seekers present themselves
        with a profile, CV, and intro video/text/audio, and employers post jobs and review
        applications. We provide the platform; we are not a party to any employment relationship
        and do not guarantee jobs, hires, or responses.
      </p>

      <H>Accounts</H>
      <p>
        You must be 18 or older to use Reelcruiter. Reelcruiter connects people directly with
        employers, so accounts are for adults. You must provide accurate information and keep your
        password secure. You
        are responsible for activity on your account. One person, one account, unless we agree
        otherwise.
      </p>

      <H>Content rules</H>
      <p>
        You own the content you upload (videos, CVs, job posts) and grant us a licence to store
        and display it solely to operate Reelcruiter. You must have the rights to what you upload.
        Prohibited: false or misleading profiles/jobs; discriminatory job ads; harassment; content
        involving minors; uploading someone else's personal data without a lawful basis; scraping
        or attempting to access other users' private data; circumventing privacy controls (for
        example, sharing a candidate's CV outside the hiring process it was sent for).
      </p>

      <H>Employers</H>
      <p>
        Employers may use candidate data <strong>only</strong> to assess that candidate for the job
        they applied to. Downloading, copying, or reusing candidate CVs/videos for other purposes
        (including other vacancies without the candidate's consent) is prohibited. Employers
        must respond to applications honestly and must not misrepresent a job, pay, or working
        conditions.
      </p>

      <H>Job seekers</H>
      <p>
        A video intro is optional: you may complete your profile and apply with a written intro or
        audio note instead, with equal visibility. We never rank or filter candidates by whether
        they uploaded a video.
      </p>

      <H>Service communications</H>
      <p>
        By creating an account, you agree that Reelcruiter may send you activity notifications in
        the app and, where your device and browser support it, by push notification. These alerts
        cover messages, followers, applications, likes, comments, and other important activity on
        the platform. Email is used only for job invites, new applications, and unread messages.
        Notifications are turned on by default; you can turn them off at any time in Settings.
      </p>

      <H>Fees</H>
      <p>
        Reelcruiter is <strong>free to use during our pilot</strong>, for job seekers and
        employers. In the future we may introduce paid plans for employers. If we do, we will
        announce it in advance, and no one will ever be charged without first agreeing to a paid
        plan. Job seekers will remain free.
      </p>

      <H>Availability and liability</H>
      <p>
        We aim for a reliable service but provide it "as is" without guarantees of uninterrupted
        availability. To the extent permitted by Dutch law, our liability is limited to the fees
        you paid us in the <strong>12 months</strong> before the claim, and we are not liable for
        indirect loss, lost profits, or hiring decisions made by employers. Nothing limits
        liability that cannot be limited by law.
      </p>

      <H>Termination</H>
      <p>
        You may delete your account at any time (Settings → Delete account). We may suspend or
        terminate accounts that break these Terms, misuse candidate data, or put users at risk:
        immediately where safety requires it, otherwise with notice and a chance to respond.
      </p>

      <H>Law</H>
      <p>
        These Terms are governed by the law of the <strong>Netherlands</strong>. Disputes go to
        the competent court in the Netherlands, after a good-faith attempt to resolve them with us
        first. You can contact us through the{" "}
        <a href="/contact" className="text-primary font-semibold hover:underline">contact form</a>{" "}
        or via "Contact support" in Settings after signing in.
      </p>
    </LegalLayout>
  );
}
