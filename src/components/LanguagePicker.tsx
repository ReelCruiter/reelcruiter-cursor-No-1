import { useMemo, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  COMMON_LANGUAGES,
  MAX_LANGUAGES,
  MAX_LANGUAGE_LENGTH,
  addLanguage,
  isLanguageSelected,
  normaliseLanguageInput,
  removeLanguage,
  suggestLanguages,
} from "@/lib/languages";

/**
 * Language picker for Edit Profile. Type to search a bundled
 * list of world languages, tap a suggestion to add it as a
 * chip, or add any typed language as a custom chip. Common
 * languages stay one tap away below the input. Selection is
 * capped at MAX_LANGUAGES and duplicates are refused.
 */
const LanguagePicker = ({
  value,
  onChange,
}: {
  value: string[];
  onChange: (languages: string[]) => void;
}) => {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const atCap = value.length >= MAX_LANGUAGES;
  const suggestions = useMemo(
    () => (atCap ? [] : suggestLanguages(query, value)),
    [query, value, atCap]
  );
  const customLabel = normaliseLanguageInput(query);
  const showCustom =
    !atCap &&
    customLabel.length > 0 &&
    !isLanguageSelected(value, customLabel) &&
    !suggestions.some((s) => s.toLowerCase() === customLabel.toLowerCase());

  const optionCount = suggestions.length + (showCustom ? 1 : 0);
  const showPanel = open && optionCount > 0;

  const add = (raw: string) => {
    const result = addLanguage(value, raw);
    if (result.ok) {
      onChange(result.languages);
      setQuery("");
      setActiveIndex(0);
      inputRef.current?.focus();
    }
  };

  const pickActive = () => {
    if (activeIndex < suggestions.length) {
      add(suggestions[activeIndex]);
    } else if (showCustom) {
      add(customLabel);
    }
  };

  const quickAdd = COMMON_LANGUAGES.filter((l) => !isLanguageSelected(value, l));

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Selected languages">
          {value.map((lang) => (
            <span
              key={lang}
              className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-full text-xs font-medium bg-primary text-primary-foreground border border-primary"
            >
              {lang}
              <button
                type="button"
                aria-label={`Remove ${lang}`}
                onClick={() => onChange(removeLanguage(value, lang))}
                className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-primary-foreground/20 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={query}
          maxLength={MAX_LANGUAGE_LENGTH}
          placeholder="Type a language"
          aria-label="Type a language"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls="language-suggestions"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((i) => Math.min(i + 1, Math.max(optionCount - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") {
              if (showPanel) {
                e.preventDefault();
                pickActive();
              }
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        />
        {showPanel && (
          <ul
            id="language-suggestions"
            role="listbox"
            className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-border bg-popover text-popover-foreground shadow-md py-1"
          >
            {suggestions.map((lang, i) => (
              <li key={lang}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === activeIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(lang)}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                    i === activeIndex ? "bg-muted" : ""
                  }`}
                >
                  {lang}
                </button>
              </li>
            ))}
            {showCustom && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={activeIndex === suggestions.length}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(customLabel)}
                  onMouseEnter={() => setActiveIndex(suggestions.length)}
                  className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${
                    activeIndex === suggestions.length ? "bg-muted" : ""
                  }`}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  Add &lsquo;{customLabel}&rsquo;
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {atCap ? (
        <p className="text-xs text-muted-foreground">
          You can add up to {MAX_LANGUAGES} languages. Remove one to add another.
        </p>
      ) : (
        quickAdd.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Common languages</p>
            <div className="flex flex-wrap gap-2">
              {quickAdd.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => add(lang)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium border bg-card text-foreground border-border hover:bg-muted transition-all active:scale-95"
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  );
};

export default LanguagePicker;
