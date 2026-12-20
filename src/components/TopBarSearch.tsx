import type { RefObject } from "react";
import { Search, UserSearch, X } from "lucide-react";
import type { TopBarSearchMode } from "@/lib/navTabs";

interface TopBarSearchProps {
  mode: TopBarSearchMode;
  /** Employers search people, job seekers search jobs: icon follows. */
  isHiring: boolean;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  /** Jump mode only: open the Feed and focus the live field. */
  onJump: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Lets the top bar stay visible while the field is focused. */
  onFocusChange?: (focused: boolean) => void;
}

const fieldClasses =
  "relative flex-1 min-w-0 max-w-md h-10 rounded-2xl border-2 border-border bg-muted/80 shadow-sm dark:bg-muted dark:border-border";

/**
 * The top bar search. On the Feed page ("live") this is the real
 * input: typing writes the shared feed search store and the
 * Feed filters in place. On every other page ("jump") it is a
 * button that opens the Feed and focuses the live field. The
 * Feed page renders no search of its own, so there is never a
 * second search box on screen.
 */
const TopBarSearch = ({
  mode,
  isHiring,
  placeholder,
  value,
  onChange,
  onClear,
  onJump,
  inputRef,
  onFocusChange,
}: TopBarSearchProps) => {
  const Icon = isHiring ? UserSearch : Search;
  const iconClasses =
    "absolute left-2.5 sm:left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 sm:w-4 sm:h-4 text-muted-foreground pointer-events-none";

  if (mode === "jump") {
    return (
      <button
        type="button"
        onClick={onJump}
        className={`${fieldClasses} flex items-center text-left pl-9 sm:pl-11 pr-3 text-[11px] sm:text-sm leading-snug text-muted-foreground hover:border-primary/40 focus:outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/20`}
        aria-label="Search"
      >
        <Icon className={iconClasses} />
        <span className="truncate">{placeholder}</span>
      </button>
    );
  }

  return (
    <div className={`${fieldClasses} flex items-center`}>
      <Icon className={iconClasses} />
      <input
        ref={inputRef}
        id="feed-search-input"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        placeholder={placeholder}
        aria-label={placeholder.replace(/…$/, "")}
        className={`w-full h-full rounded-2xl bg-transparent pl-9 sm:pl-11 text-[11px] sm:text-sm leading-snug text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 ${
          value ? "pr-9" : "pr-3"
        }`}
      />
      {value && (
        <button
          type="button"
          onClick={onClear}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          aria-label="Clear search"
        >
          <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      )}
    </div>
  );
};

export default TopBarSearch;
