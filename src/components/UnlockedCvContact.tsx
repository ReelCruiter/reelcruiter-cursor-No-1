import { useEffect, useState } from "react";
import { Mail, Phone } from "lucide-react";
import {
  loadResumeContact,
  phoneHref,
  type ResumeContact,
} from "@/lib/resumeContact";

/**
 * Phone/email unlocked after the candidate applies (pilot rule).
 * Rendered only beside the full CV for a hiring viewer who is
 * not the candidate; extraction reads the full CV text, which
 * storage only serves to viewers with access. Blurred/locked
 * views never mount this.
 */
const UnlockedCvContact = ({
  url,
  fileName,
  candidateFirstName,
}: {
  url: string;
  fileName: string;
  candidateFirstName: string;
}) => {
  const [contact, setContact] = useState<ResumeContact | null>(null);

  useEffect(() => {
    let live = true;
    setContact(null);
    loadResumeContact(url, fileName)
      .then((result) => {
        if (live) setContact(result);
      })
      .catch(() => {
        if (live) setContact({ email: null, phone: null });
      });
    return () => {
      live = false;
    };
  }, [url, fileName]);

  if (!contact || (!contact.email && !contact.phone)) return null;

  return (
    <section
      className="mt-3 rounded-2xl border border-primary/30 bg-primary/[0.06] p-5 sm:p-6"
      aria-label="Contact details"
    >
      <h2 className="font-heading font-bold text-base text-foreground">
        Contact {candidateFirstName}
      </h2>
      <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
        {candidateFirstName} applied to your job, so their phone and email are
        unlocked.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        {contact.phone && (
          <a
            href={phoneHref(contact.phone)}
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline break-all"
          >
            <Phone className="w-4 h-4 shrink-0" />
            {contact.phone}
          </a>
        )}
        {contact.email && (
          <a
            href={`mailto:${contact.email}`}
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline break-all"
          >
            <Mail className="w-4 h-4 shrink-0" />
            {contact.email}
          </a>
        )}
      </div>
    </section>
  );
};

export default UnlockedCvContact;
