/**
 * Shared currency handling for every place money appears in the app:
 * job posting pay, Open to Work salary expectation, and every pay
 * display (cards, job detail, applications, data export).
 *
 * One list, one default (EUR for the Amsterdam pilot), one symbol
 * lookup, and one legacy mapping so older stored values (symbols
 * like "$" or codes like "USD") keep displaying correctly without
 * rewriting stored data.
 */

export interface CurrencyOption {
  code: string;
  symbol: string;
  name: string;
}

export const DEFAULT_CURRENCY = "EUR";

export const CURRENCIES: CurrencyOption[] = [
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "USD", symbol: "$", name: "US dollar" },
  { code: "GBP", symbol: "£", name: "British pound" },
  { code: "CHF", symbol: "CHF", name: "Swiss franc" },
  { code: "PLN", symbol: "zł", name: "Polish zloty" },
  { code: "SEK", symbol: "kr", name: "Swedish krona" },
  { code: "NOK", symbol: "kr", name: "Norwegian krone" },
  { code: "DKK", symbol: "kr", name: "Danish krone" },
  { code: "CZK", symbol: "Kč", name: "Czech koruna" },
  { code: "HUF", symbol: "Ft", name: "Hungarian forint" },
  { code: "RON", symbol: "lei", name: "Romanian leu" },
  { code: "BGN", symbol: "лв", name: "Bulgarian lev" },
  { code: "TRY", symbol: "₺", name: "Turkish lira" },
  { code: "AED", symbol: "AED", name: "UAE dirham" },
  { code: "SAR", symbol: "SAR", name: "Saudi riyal" },
  { code: "QAR", symbol: "QAR", name: "Qatari riyal" },
  { code: "INR", symbol: "₹", name: "Indian rupee" },
  { code: "PKR", symbol: "Rs", name: "Pakistani rupee" },
  { code: "BDT", symbol: "৳", name: "Bangladeshi taka" },
  { code: "PHP", symbol: "₱", name: "Philippine peso" },
  { code: "IDR", symbol: "Rp", name: "Indonesian rupiah" },
  { code: "AUD", symbol: "A$", name: "Australian dollar" },
  { code: "CAD", symbol: "C$", name: "Canadian dollar" },
  { code: "NZD", symbol: "NZ$", name: "New Zealand dollar" },
  { code: "JPY", symbol: "¥", name: "Japanese yen" },
  { code: "CNY", symbol: "¥", name: "Chinese yuan" },
  { code: "ZAR", symbol: "R", name: "South African rand" },
  { code: "NGN", symbol: "₦", name: "Nigerian naira" },
  { code: "KES", symbol: "KSh", name: "Kenyan shilling" },
  { code: "EGP", symbol: "E£", name: "Egyptian pound" },
  { code: "MAD", symbol: "MAD", name: "Moroccan dirham" },
  { code: "BRL", symbol: "R$", name: "Brazilian real" },
  { code: "MXN", symbol: "MX$", name: "Mexican peso" },
];

export const CURRENCY_CODES: string[] = CURRENCIES.map((c) => c.code);

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

/** Legacy stored values: bare symbols and aliases map to their code. */
const LEGACY_SYMBOL_TO_CODE: Record<string, string> = {
  "€": "EUR",
  "$": "USD",
  "£": "GBP",
  "₹": "INR",
  "¥": "JPY",
  "A$": "AUD",
  "C$": "CAD",
  "NZ$": "NZD",
  "R$": "BRL",
  "₺": "TRY",
  "₱": "PHP",
  "₦": "NGN",
  "৳": "BDT",
  "zł": "PLN",
  "Kč": "CZK",
  "Ft": "HUF",
  "лв": "BGN",
  "Rs": "PKR",
  "Rp": "IDR",
  "E£": "EGP",
};

/**
 * Normalize any stored currency value (code, legacy symbol, mixed
 * case, empty) to an ISO code. Unknown three-letter codes are kept
 * uppercased so display can still show them; anything else falls
 * back to the default.
 */
export function normalizeCurrencyCode(value?: string | null): string {
  const raw = (value ?? "").trim();
  if (!raw) return DEFAULT_CURRENCY;
  const legacy = LEGACY_SYMBOL_TO_CODE[raw];
  if (legacy) return legacy;
  const upper = raw.toUpperCase();
  if (BY_CODE.has(upper)) return upper;
  if (/^[A-Z]{3}$/.test(upper)) return upper;
  return DEFAULT_CURRENCY;
}

export function isKnownCurrency(value?: string | null): boolean {
  return BY_CODE.has(normalizeCurrencyCode(value));
}

/** Display symbol for a code or legacy value ("USD" and "$" both give "$"). */
export function currencySymbolFor(value?: string | null): string {
  const code = normalizeCurrencyCode(value);
  const known = BY_CODE.get(code);
  if (known) return known.symbol;
  return `${code} `;
}

/** Select option label, e.g. "EUR (€)" or "CHF (Swiss franc)" style fallback. */
export function currencyOptionLabel(code: string): string {
  const normalized = normalizeCurrencyCode(code);
  const known = BY_CODE.get(normalized);
  if (!known) return normalized;
  return known.symbol === known.code
    ? `${known.code} (${known.name})`
    : `${known.code} (${known.symbol})`;
}

/**
 * Detect the currency a legacy free-text pay string was written in
 * (Open to Work salary text like "$60k to $90k/yr" or "EUR 3000").
 * Used so the money icon next to old posts follows their currency.
 */
export function detectCurrencyFromText(text?: string | null): string {
  const raw = (text ?? "").trim();
  if (!raw) return DEFAULT_CURRENCY;
  const codeMatch = raw.match(/\b(EUR|USD|GBP|CHF|PLN|SEK|NOK|DKK|CZK|HUF|RON|BGN|TRY|AED|SAR|QAR|INR|PKR|BDT|PHP|IDR|AUD|CAD|NZD|JPY|CNY|ZAR|NGN|KES|EGP|MAD|BRL|MXN)\b/i);
  if (codeMatch) return codeMatch[1].toUpperCase();
  // Longest symbols first so "A$" wins over "$".
  const symbols = Object.keys(LEGACY_SYMBOL_TO_CODE).sort((a, b) => b.length - a.length);
  for (const symbol of symbols) {
    if (raw.includes(symbol)) return LEGACY_SYMBOL_TO_CODE[symbol];
  }
  return DEFAULT_CURRENCY;
}

/**
 * The currency code to use for a post's pay display and icon:
 * structured pay currency wins, legacy salary text is detected,
 * otherwise the euro default.
 */
export function resolvePayCurrencyCode(post: {
  payCurrency?: string | null;
  salary?: string | null;
}): string {
  if (post.payCurrency && post.payCurrency.trim()) {
    return normalizeCurrencyCode(post.payCurrency);
  }
  if (post.salary && post.salary.trim()) {
    return detectCurrencyFromText(post.salary);
  }
  return DEFAULT_CURRENCY;
}
