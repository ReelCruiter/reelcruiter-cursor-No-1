/**
 * Canonical skill identity for CV-fill merging (Muhammad's rule,
 * 2026-12-21: a CV upload fills only areas not already done).
 *
 * The AI names the same competency slightly differently on each
 * analysis ("Retail Operations", then "Retail Operations
 * Management"; "Team Management", then "Team Leadership"), so an
 * exact-match dedupe kept adding near-duplicates on every upload
 * (live: skills grew 8 -> 10 -> 13 over three uploads of one CV).
 * canonicalSkillKey maps those variants to one key so a skill the
 * profile already covers counts as done. Mirrored in the
 * analyze-resume edge function; keep the two in sync.
 */

/** Token synonyms: variant wording for the same competency. */
const SKILL_TOKEN_SYNONYMS: Record<string, string> = {
  leadership: "management",
  managing: "management",
  managerial: "management",
  supervision: "management",
  supervising: "management",
  supervisory: "management",
  operations: "operation",
  operational: "operation",
  organization: "organisation",
  organizational: "organisation",
  organisational: "organisation",
};

/** Praise words that never change which skill is meant. */
const SKILL_FILLER_TOKENS = new Set([
  "excellent",
  "strong",
  "good",
  "advanced",
  "professional",
  "effective",
  "proven",
]);

/**
 * Generic qualifier tokens. Dropped when a more specific token
 * remains, so "Retail Operations" and "Retail Operations
 * Management" share a key, while "Operations Management" (nothing
 * more specific) keeps its full key.
 */
const SKILL_GENERIC_TOKENS = new Set(["management", "operation", "skill", "skills"]);

function singularizeSkillToken(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (
    token.length > 3 &&
    token.endsWith("s") &&
    !token.endsWith("ss") &&
    !token.endsWith("us")
  ) {
    return token.slice(0, -1);
  }
  return token;
}

/**
 * One comparison key per skill meaning: case, punctuation,
 * accents, plurals, synonym tokens and generic qualifiers are
 * normalised away. Returns "" for input with no letters or digits.
 */
export function canonicalSkillKey(skill: string): string {
  const text = skill
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\bfront desk\b/g, "reception")
    .replace(/\bcustomer care\b/g, "customer service")
    .replace(/\bteamwork\b/g, "team work");
  if (!text) return "";

  let tokens = text
    .split(" ")
    .filter(Boolean)
    .map((token) => singularizeSkillToken(SKILL_TOKEN_SYNONYMS[token] ?? token));

  const meaningful = tokens.filter((token) => !SKILL_FILLER_TOKENS.has(token));
  if (meaningful.length > 0) tokens = meaningful;

  const core = tokens.filter((token) => !SKILL_GENERIC_TOKENS.has(token));
  if (core.length > 0) tokens = core;

  return tokens.join(" ");
}
