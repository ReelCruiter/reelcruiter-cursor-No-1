import { Globe } from "lucide-react";

interface ProfileLanguagesSectionProps {
  languages?: string[] | null;
  onEdit?: () => void;
}

/**
 * Languages, shown only when set. Shared by the own profile page and
 * public profiles so both render the same section. Availability
 * lives near the top of the profile instead (ProfileAvailabilityLine).
 */
const ProfileLanguagesSection = ({ languages, onEdit }: ProfileLanguagesSectionProps) => {
  const langs = (languages ?? []).filter((lang) => lang.trim().length > 0);
  if (langs.length === 0) return null;

  return (
    <section className="mt-4 bg-background rounded-2xl px-5 py-5 card-shadow">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-heading font-extrabold text-foreground text-[15px] flex items-center gap-2">
          <span className="text-primary">
            <Globe className="w-4 h-4" />
          </span>
          Languages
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
    </section>
  );
};

export default ProfileLanguagesSection;
