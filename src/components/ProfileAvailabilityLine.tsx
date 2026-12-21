import { CalendarDays } from "lucide-react";
import { availabilityDisplayLabel, parseAvailabilityDate } from "@/lib/searchFilters";

interface ProfileAvailabilityLineProps {
  availability?: string | null;
  availabilityDate?: string | null;
  className?: string;
}

/**
 * When the candidate can start, shown near the top of the profile
 * under the name and location so employers see it at a glance.
 * Renders nothing when availability is unset. A from_date without a
 * stored date also renders nothing: the shared label for that state
 * is picker wording ("Choose a date"), not something to show
 * viewers.
 */
const ProfileAvailabilityLine = ({
  availability,
  availabilityDate,
  className = "mt-2",
}: ProfileAvailabilityLineProps) => {
  if (availability === "from_date" && !parseAvailabilityDate(availabilityDate)) {
    return null;
  }
  const label = availabilityDisplayLabel(availability, availabilityDate);
  if (!label) return null;

  return (
    <div className={`flex items-start gap-1 text-xs text-muted-foreground ${className}`}>
      <CalendarDays className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
      <span className="break-words">{label}</span>
    </div>
  );
};

export default ProfileAvailabilityLine;
