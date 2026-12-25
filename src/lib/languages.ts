/**
 * Language picker data and rules.
 *
 * The profile stores plain language names in profiles.languages
 * (text array). The picker suggests from a bundled list of the
 * most spoken languages worldwide plus every European language,
 * and also accepts any typed language as a custom entry, so
 * nobody is limited to the list. Matching everywhere (picker
 * dedupe, search filters) is case-insensitive on the stored
 * string, and known languages always store their canonical
 * spelling from the list below.
 */

/** Quick-add chips shown under the picker input. */
export const COMMON_LANGUAGES = [
  "Dutch",
  "English",
  "German",
  "French",
  "Spanish",
  "Polish",
  "Turkish",
  "Arabic",
  "Ukrainian",
  "Portuguese",
  "Italian",
  "Romanian",
] as const;

/**
 * Bundled suggestion list: the most spoken languages worldwide
 * first (roughly by speakers), then the remaining European and
 * regional languages. Custom typed entries cover anything else.
 */
export const ALL_LANGUAGES = [
  "Mandarin Chinese",
  "English",
  "Hindi",
  "Spanish",
  "French",
  "Arabic",
  "Bengali",
  "Portuguese",
  "Russian",
  "Urdu",
  "Indonesian",
  "German",
  "Japanese",
  "Nigerian Pidgin",
  "Marathi",
  "Telugu",
  "Turkish",
  "Tamil",
  "Vietnamese",
  "Tagalog",
  "Korean",
  "Persian",
  "Hausa",
  "Swahili",
  "Italian",
  "Thai",
  "Gujarati",
  "Kannada",
  "Javanese",
  "Polish",
  "Ukrainian",
  "Malayalam",
  "Punjabi",
  "Odia",
  "Maithili",
  "Burmese",
  "Azerbaijani",
  "Bhojpuri",
  "Romanian",
  "Dutch",
  "Kurdish",
  "Uzbek",
  "Sindhi",
  "Amharic",
  "Fulfulde",
  "Yoruba",
  "Igbo",
  "Malay",
  "Cebuano",
  "Nepali",
  "Sinhala",
  "Khmer",
  "Turkmen",
  "Assamese",
  "Greek",
  "Czech",
  "Swedish",
  "Hungarian",
  "Belarusian",
  "Kazakh",
  "Somali",
  "Serbian",
  "Bulgarian",
  "Danish",
  "Finnish",
  "Slovak",
  "Norwegian",
  "Croatian",
  "Lithuanian",
  "Slovenian",
  "Latvian",
  "Estonian",
  "Catalan",
  "Basque",
  "Galician",
  "Welsh",
  "Irish",
  "Icelandic",
  "Albanian",
  "Macedonian",
  "Bosnian",
  "Montenegrin",
  "Georgian",
  "Armenian",
  "Hebrew",
  "Pashto",
  "Dari",
  "Tajik",
  "Kyrgyz",
  "Mongolian",
  "Lao",
  "Tibetan",
  "Uyghur",
  "Cantonese",
  "Hokkien",
  "Hakka",
  "Zulu",
  "Xhosa",
  "Afrikaans",
  "Shona",
  "Tswana",
  "Luganda",
  "Kinyarwanda",
  "Malagasy",
  "Quechua",
  "Guarani",
  "Aymara",
  "Haitian Creole",
  "Jamaican Patois",
  "Maori",
  "Hawaiian",
  "Samoan",
  "Tongan",
  "Fijian",
  "Maltese",
  "Luxembourgish",
  "Frisian",
  "Scots Gaelic",
  "Breton",
  "Corsican",
  "Sardinian",
  "Occitan",
  "Asturian",
  "Aragonese",
  "Romansh",
  "Faroese",
  "Sami",
  "Yiddish",
  "Romani",
  "Esperanto",
  "Rajasthani",
  "Chhattisgarhi",
  "Magahi",
  "Saraiki",
  "Balochi",
  "Tigrinya",
  "Oromo",
  "Bambara",
  "Wolof",
  "Ewe",
  "Twi",
  "Ga",
  "Fon",
  "Kanuri",
  "Nyanja",
  "Bemba",
  "Sotho",
  "Venda",
  "Tsonga",
  "Swazi",
  "Ndebele",
  "Kikuyu",
  "Luo",
  "Dinka",
  "Berber",
  "Tamazight",
  "Sundanese",
  "Madurese",
  "Minangkabau",
  "Acehnese",
  "Balinese",
  "Ilocano",
  "Hiligaynon",
  "Waray",
  "Kapampangan",
  "Bikol",
  "Pangasinan",
  "Dzongkha",
  "Dhivehi",
  "Konkani",
  "Kashmiri",
  "Dogri",
  "Manipuri",
  "Bodo",
  "Santali",
  "Khasi",
  "Mizo",
  "Tatar",
  "Bashkir",
  "Chuvash",
  "Yakut",
  "Ossetian",
  "Chechen",
  "Avar",
  "Sorbian",
  "Kashubian",
  "Silesian",
  "Rusyn",
  "Valencian",
  "Mirandese",
  "Leonese",
  "Walloon",
  "Picard",
  "Norman",
  "Greenlandic",
  "Inuktitut",
  "Cree",
  "Ojibwe",
  "Navajo",
  "Cherokee",
  "Lakota",
  "Tetum",
  "Tok Pisin",
  "Bislama",
  "Sign Language",
] as const;

export const MAX_LANGUAGES = 8;
export const MAX_LANGUAGE_LENGTH = 40;

const LANGUAGE_ALIASES: Record<string, string> = {
  nederlands: "Dutch", hollands: "Dutch", niderlandzki: "Dutch",
  holenderski: "Dutch", engels: "English", angielski: "English",
  duits: "German", niemiecki: "German", frans: "French",
  francuski: "French", spaans: "Spanish", "hiszpański": "Spanish",
  hiszpanski: "Spanish", pools: "Polish", polski: "Polish",
  italiaans: "Italian", "włoski": "Italian", wloski: "Italian",
  oekrains: "Ukrainian", "ukraiński": "Ukrainian", ukrainski: "Ukrainian",
  russisch: "Russian", rosyjski: "Russian", turks: "Turkish",
  turecki: "Turkish", arabisch: "Arabic", portugees: "Portuguese",
  roemeens: "Romanian", deutsch: "German", français: "French",
  francais: "French", español: "Spanish", espanol: "Spanish",
  português: "Portuguese", portugues: "Portuguese", italiano: "Italian",
  nederlandsch: "Dutch",
};

const canonicalByLower = new Map<string, string>([
  ...ALL_LANGUAGES.map((l) => [l.toLowerCase(), l] as [string, string]),
  ...Object.entries(LANGUAGE_ALIASES),
]);

/** Canonical spelling for a known language, or null when unknown. */
export function canonicalLanguage(raw: string): string | null {
  return canonicalByLower.get(raw.trim().toLowerCase()) ?? null;
}

/**
 * Clean typed input into a storable language name: trimmed,
 * single spaces, title-cased per word or hyphen segment, capped
 * at MAX_LANGUAGE_LENGTH characters. Returns "" for blank input.
 */
export function normaliseLanguageInput(raw: string): string {
  const collapsed = raw.trim().replace(/\s+/g, " ").slice(0, MAX_LANGUAGE_LENGTH).trim();
  if (!collapsed) return "";
  return collapsed
    .split(" ")
    .map((word) =>
      word
        .split("-")
        .map((part) =>
          part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part
        )
        .join("-")
    )
    .join(" ");
}

/** True when the language (any casing) is already selected. */
export function isLanguageSelected(selected: readonly string[], raw: string): boolean {
  const target = (canonicalLanguage(raw) ?? raw.trim()).toLowerCase();
  if (!target) return false;
  return selected.some(
    (l) => (canonicalLanguage(l) ?? l.trim()).toLowerCase() === target
  );
}

/**
 * Suggestions for the picker input: case-insensitive matches from
 * ALL_LANGUAGES, prefix matches first, then substring matches,
 * list order kept inside each group. Already-selected languages
 * are excluded. An empty query suggests nothing.
 */
export function suggestLanguages(
  query: string,
  selected: readonly string[],
  limit = 8
): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const prefix: string[] = [];
  const contains: string[] = [];
  for (const lang of ALL_LANGUAGES) {
    if (isLanguageSelected(selected, lang)) continue;
    const lower = lang.toLowerCase();
    if (lower.startsWith(q)) prefix.push(lang);
    else if (lower.includes(q)) contains.push(lang);
  }
  return [...prefix, ...contains].slice(0, limit);
}

export type AddLanguageResult =
  | { ok: true; languages: string[]; added: string }
  | { ok: false; languages: string[]; reason: "empty" | "duplicate" | "cap" };

/**
 * Add a language (suggestion or typed custom entry) to the
 * selection. Known languages store their canonical spelling;
 * custom entries store the normalised typed text. Duplicates
 * (case-insensitive) and selections beyond MAX_LANGUAGES are
 * refused without changing the list.
 */
export function addLanguage(selected: readonly string[], raw: string): AddLanguageResult {
  const languages = [...selected];
  const normalised = normaliseLanguageInput(raw);
  if (!normalised) return { ok: false, languages, reason: "empty" };
  const value = canonicalLanguage(normalised) ?? normalised;
  if (isLanguageSelected(languages, value)) {
    return { ok: false, languages, reason: "duplicate" };
  }
  if (languages.length >= MAX_LANGUAGES) {
    return { ok: false, languages, reason: "cap" };
  }
  return { ok: true, languages: [...languages, value], added: value };
}

/** Remove a language (case-insensitive) from the selection. */
export function removeLanguage(selected: readonly string[], raw: string): string[] {
  const target = raw.trim().toLowerCase();
  return selected.filter((l) => l.toLowerCase() !== target);
}

/**
 * Options for the Feed language filter: the common languages
 * first (their usual order), then every other language actually
 * present in the given profiles, alphabetical. Custom entries
 * stay filterable because present languages are included.
 * Dedupe is case-insensitive and keeps the canonical spelling
 * for known languages.
 */
export function mergeLanguageFilterOptions(
  present: readonly (readonly string[] | null | undefined)[]
): string[] {
  const seen = new Set<string>();
  const extras: string[] = [];
  for (const list of present) {
    for (const raw of list ?? []) {
      const value = canonicalLanguage(raw) ?? normaliseLanguageInput(raw);
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (!COMMON_LANGUAGES.some((c) => c.toLowerCase() === key)) extras.push(value);
    }
  }
  extras.sort((a, b) => a.localeCompare(b));
  return [...COMMON_LANGUAGES, ...extras];
}
