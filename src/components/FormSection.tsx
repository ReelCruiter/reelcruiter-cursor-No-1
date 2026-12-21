import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface FormSectionProps {
  /** Section heading. Pass a Label when it should focus a field. */
  title?: ReactNode;
  /** Renders the optional suffix next to the heading. */
  optional?: boolean;
  /** Suffix wording, kept identical to each surface's existing copy. */
  optionalLabel?: string;
  /** Helper text shown under the heading. */
  description?: ReactNode;
  /** Small icon shown before the heading. */
  icon?: ReactNode;
  className?: string;
  titleClassName?: string;
  contentClassName?: string;
  children: ReactNode;
}

/**
 * One bordered card per form section (Muhammad, 2026-12-21):
 * Edit Profile sections ran into each other in one long column,
 * so every form surface now groups each section in the same
 * card with clear space between cards. Visual grouping only;
 * fields, copy and behaviour stay with the caller.
 */
const FormSection = ({
  title,
  optional = false,
  optionalLabel = "(Optional)",
  description,
  icon,
  className,
  titleClassName,
  contentClassName,
  children,
}: FormSectionProps) => (
  <section
    className={cn(
      "rounded-2xl border border-border/60 bg-card p-4 card-shadow",
      className,
    )}
  >
    {(title || description) && (
      <div className="mb-3 space-y-1">
        {title && (
          <div
            className={cn(
              "flex items-center gap-2 text-sm font-semibold text-card-foreground",
              titleClassName,
            )}
          >
            {icon}
            <span>
              {title}
              {optional && (
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {optionalLabel}
                </span>
              )}
            </span>
          </div>
        )}
        {description && (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
    )}
    <div className={cn("space-y-3", contentClassName)}>{children}</div>
  </section>
);

export default FormSection;
