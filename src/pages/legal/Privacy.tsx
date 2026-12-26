import LegalLayout from "@/components/LegalLayout";

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="text-xl font-heading font-bold text-foreground pt-4">{children}</h2>
);

export default function Privacy() {
  return (
    <LegalLayout title="Privacy Policy">
      <p><strong>Last updated:</strong> 26 December 2026</p>

      <H>Who we are</H>
      <p>
        Reelcruiter is currently operated by <strong>Muhammad Abbas</strong> as a private
        individual during its pilot phase ("we", "us"). Business registration details will be
        added before paid services are offered. We are the data controller for personal data
        processed through reelcruiter.com. For privacy questions, contact us through the{" "}
        <a href="/contact" className="text-primary font-semibold hover:underline">contact form</a>{" "}
        or via "Contact support" in Settings after signing in.
      </p>

      <H>What we collect, and why</H>
      <ul className="list-disc pl-5 space-y-1">
        <li><strong>Account data:</strong> name, email, password (hashed), role (job seeker / employer), and your confirmation that you are 18 or older. <em>Purpose:</em> create and secure your account. <em>Basis:</em> performance of our contract with you.</li>
        <li><strong>Profile data:</strong> bio, skills, experience, location, CV, intro video/text/audio, and contact details you choose to add. <em>Purpose:</em> show your profile to employers as described below, and let you apply for jobs. <em>Basis:</em> contract.</li>
        <li><strong>Application data:</strong> jobs you apply to, messages with employers, application status (applied / reviewed / shortlisted / rejected / withdrawn). <em>Purpose:</em> run the hiring process you took part in. <em>Basis:</em> contract.</li>
        <li><strong>Employer data:</strong> company name, website, job posts and job videos. <em>Purpose:</em> publish jobs and manage applications. <em>Basis:</em> contract.</li>
        <li><strong>Technical data:</strong> device/browser information, IP address, and logs needed for security and to keep the service working. <em>Basis:</em> legitimate interests (security and reliability).</li>
        <li><strong>Support data:</strong> messages you send us. <em>Basis:</em> contract / legitimate interests.</li>
      </ul>
      <p>
        We do <strong>not</strong> use your data for AI scoring, ranking, emotion recognition, or
        biometric identification, and we do not sell personal data.
      </p>

      <H>Who can see what</H>
      <ul className="list-disc pl-5 space-y-1">
        <li>Your <strong>date of birth is never shown to employers</strong>. We do not store your date of birth at all. It is only used to confirm you are 18 or older when you sign up.</li>
        <li>Your <strong>CV</strong> can be read by signed-in users in a preview copy with your phone number and email address hidden. The full CV, including your contact details, opens automatically for an employer you have an active application with, from the moment you apply to their job. If you withdraw an application, or the employer rejects it, that employer's access to the full CV ends and they return to the preview copy. CVs open through short-lived signed links, and signed-out visitors cannot open any CV.</li>
        <li>Your public profile (name, bio, skills, experience, location area and videos) is visible to other signed-in users so employers can discover you. Your contact details are never part of that public profile: they stay hidden in the CV preview until you apply.</li>
        <li>Employers see the applications sent to their own jobs. For candidates who have not applied to them, employers can only read the CV preview with contact details hidden.</li>
      </ul>

      <H>Who processes data for us</H>
      <p>
        We use service providers ("processors") only to run Reelcruiter, under data-processing
        agreements: <strong>Supabase</strong> (database, sign-in and file storage),{" "}
        <strong>Vercel</strong> (website hosting), <strong>Resend</strong> (sign-up, password,
        welcome, invite, application and message emails), <strong>Groq</strong> (reading the text
        of a CV you upload, to fill in your profile), <strong>Cerebras</strong> (backup CV
        reading, only if we switch it on), <strong>OpenAI</strong> (backup CV reading, only
        if the first services fail), your browser's <strong>push service</strong> (phone
        and browser alerts), and <strong>Namecheap Private Email</strong> (our support mailbox).
        Your account data is stored in the <strong>EU (Ireland)</strong>.
      </p>

      <H>How long we keep it</H>
      <ul className="list-disc pl-5 space-y-1">
        <li><strong>Account and profile data:</strong> while your account is active. Delete your account and we delete this data within <strong>30 days</strong>, except where law requires longer retention.</li>
        <li><strong>Applications:</strong> if an application is rejected or withdrawn, the application data is deleted within <strong>28 days after the decision</strong>. Until then the employer can see that the application was withdrawn, but no longer has access to the full CV.</li>
        <li><strong>Job posts:</strong> while published, and <strong>90 days</strong> after removal for dispute handling.</li>
        <li><strong>Security logs:</strong> <strong>90 days</strong>.</li>
        <li><strong>Support messages:</strong> <strong>12 months</strong> after resolution.</li>
      </ul>

      <H>Notifications</H>
      <p>
        We send push notifications about activity on your account, such as messages, new followers,
        job applications, likes, and comments. Email is used only for one welcome email, job invites, new applications,
        and unread messages. When you sign up, you consent to these service communications as
        described in our Terms. Notifications are enabled by default; you may opt out anytime under
        Settings → Notifications.
      </p>
      <p>
        For push notifications, we store a device subscription identifier and use it only to deliver
        alerts you have not opted out of. Your browser or device may ask for separate permission before
        push alerts can be shown.
      </p>

      <H>Your rights</H>
      <p>
        You can, at any time: access your data; <strong>download your data</strong> (Settings →
        "Download my data": profile, applications, messages, and uploaded-file list); correct it;
        delete it; restrict or object to processing; and withdraw consent where consent was the
        basis. Contact us through the{" "}
        <a href="/contact" className="text-primary font-semibold hover:underline">contact form</a>{" "}
        and we respond within one month.
        You may also complain to the Dutch Data Protection Authority (Autoriteit Persoonsgegevens).
      </p>

      <H>Age</H>
      <p>
        You must be <strong>18 or older</strong> to use Reelcruiter. Reelcruiter connects people
        directly with employers, so accounts are for adults. We do not knowingly collect data from
        anyone under 18; if we learn an account belongs to someone under 18, we delete it.
      </p>

      <H>Cookies</H>
      <p>
        We use only cookies/storage needed to sign you in and keep the service secure. We do not
        use advertising or tracking cookies.
      </p>

      <H>Changes</H>
      <p>
        If we change this policy materially, we will announce it in the app and by email before it
        takes effect.
      </p>
    </LegalLayout>
  );
}
