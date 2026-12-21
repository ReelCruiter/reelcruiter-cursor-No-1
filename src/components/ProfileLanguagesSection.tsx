import { Globe } from "lucide-react";
import { availabilityDisplayLabel } from "@/lib/searchFilters";

interface ProfileLanguagesSectionProps {
  languages?: string[] | null;
  availability?: string | null;
  availabilityDate?: string | null;
  /** Availability is a job-seeker field; hiring profiles hide it. */
  showAvailability?: boolean;
  onEdit?: () => void;
}

/**
 * Languages and availability, shown only when set. Shared by the own
 * profile page and public profiles so both render the same section.
 */
const ProfileLanguagesSection = ({
  languages,
  availability,
  availabilityDate,
  showAvailability = true,
  onEdit,
}: ProfileLanguagesSectionProps) => {
  const langs = (languages ?? []).filter((lang) => lang.trim().length > 0);
  const availabilityText = showAvailability
    ? availabilityDisplayLabel(availability, availabilityDate)
    : "";
  if (langs.length === 0 && !availabilityText) return null;

  return (
    <section className="mt-4 bg-background rounded-2xl px-5 py-5 card-shadow">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-heading font-extrabold text-foreground text-[15px] flex items-center gap-2">
          <span className="text-primary">
            <Globe className="w-4 h-4" />
          </span>
          Languages and availability
        </h2>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="text-xs font-bold text-primary hover:underline tracking-tag"
          >
            Edit
          </button>
        )}
      </div>
      {langs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {langs.map((lang) => (
            <span
              key={lang}
              className="px-3 py-1.5 rounded-full text-xs font-medium bg-muted text-foreground border border-border"
            >
              {lang}
            </span>
          ))}
        </div>
      )}
      {availabilityText && (
        <p className="text-sm text-foreground/80 mt-2">Availability: {availabilityText}</p>
      )}
    </section>
  );
};

export default ProfileLanguagesSection;
