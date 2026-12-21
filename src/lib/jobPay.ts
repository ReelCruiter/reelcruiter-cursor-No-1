/**
 * Step 3.4: structured job pay (amount + currency + period).
 *
 * Employers enter pay as structured fields instead of free text, so the
 * app can display it consistently ("€14.50/hour", "€3,000/month") and
 * later filter/sort by it. Jobs posted before this step only have the
 * free-text `salary` column — display falls back to that text.
 */

import {
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  currencySymbolFor,
  normalizeCurrencyCode,
} from "./currencies";

export type PayPeriod = "hour" | "month" | "year";

export const PAY_PERIODS: PayPeriod[] = ["hour", "month", "year"];

export const PAY_PERIOD_LABEL: Record<PayPeriod, string> = {
  hour: "per hour",
  month: "per month",
  year: "per year",
};

/** Every currency the pay form offers: the shared list, EUR first. */
export const PAY_CURRENCIES: string[] = CURRENCY_CODES;
export type PayCurrency = string;

export interface StructuredPay {
  amount?: number | null;
  amountMax?: number | null;
  currency?: string | null;
  period?: PayPeriod | string | null;
}

export function isPayPeriod(value: unknown): value is PayPeriod {
  return value === "hour" || value === "month" || value === "year";
}

export function currencySymbol(currency?: string | null): string {
  return currencySymbolFor(currency);
}

/** Format one amount: whole numbers get thousands separators, cents stay. */
export function formatPayAmount(amount: number, currency?: string | null): string {
  const symbol = currencySymbol(currency);
  const rounded = Math.round(amount * 100) / 100;
  const text = Number.isInteger(rounded)
    ? rounded.toLocaleString("en-US")
    : rounded.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${symbol}${text}`;
}

/**
 * Display string for structured pay, or "" when there is no usable
 * amount. A max above the amount renders as a range.
 */
export function formatStructuredPay(pay: StructuredPay): string {
  const amount = typeof pay.amount === "number" && pay.amount > 0 ? pay.amount : null;
  if (amount === null) return "";
  const period = isPayPeriod(pay.period) ? pay.period : "month";
  const max =
    typeof pay.amountMax === "number" && pay.amountMax > amount ? pay.amountMax : null;
  const amountText = max
    ? `${formatPayAmount(amount, pay.currency)} to ${formatPayAmount(max, pay.currency)}`
    : formatPayAmount(amount, pay.currency);
  return `${amountText}/${period}`;
}

/** Structured pay wins; legacy free-text salary is the fallback. */
export function displayPay(post: {
  salary?: string | null;
  payAmount?: number | null;
  payAmountMax?: number | null;
  payCurrency?: string | null;
  payPeriod?: string | null;
}): string {
  const structured = formatStructuredPay({
    amount: post.payAmount,
    amountMax: post.payAmountMax,
    currency: post.payCurrency,
    period: post.payPeriod,
  });
  if (structured) return structured;
  return post.salary?.trim() || "";
}

/**
 * Parse a typed amount ("14.50", "14,50", "3,000", "€3000").
 * Returns null for empty input, NaN-free positive number otherwise,
 * or "invalid" when the text cannot be an amount.
 */
export function parsePayAmount(raw: string): number | null | "invalid" {
  const text = raw
    .trim()
    .replace(/\b(EUR|USD|GBP|CHF|PLN|SEK|NOK|DKK|CZK|HUF|RON|BGN|TRY|AED|SAR|QAR|INR|PKR|BDT|PHP|IDR|AUD|CAD|NZD|JPY|CNY|ZAR|NGN|KES|EGP|MAD|BRL|MXN)\b/gi, "")
    .replace(/[€$£₹¥₺₱₦৳\s]/g, "")
    .replace(/^(A\$|C\$|NZ\$|R\$|MX\$|zł|Kč|Ft|лв|Rs|Rp|E£|KSh|lei|kr|CHF|AED|SAR|QAR|MAD)/i, "");
  if (!text) return null;
  // Thousands separators: 3,000 / 3.000 / 1,234,567 — but a single comma
  // with 1-2 trailing digits is a decimal comma (14,50). A single dot
  // with 3 trailing digits counts as thousands only for round
  // thousands (3.000); otherwise it reads as 3-decimal money (14.505),
  // which is not a valid amount.
  let normalized = text;
  if (/^\d{1,3}(,\d{3})+$/.test(text) || /^\d{1,3}(\.\d{3}){2,}$/.test(text) || /^\d{1,3}\.000$/.test(text)) {
    normalized = text.replace(/[.,]/g, "");
  } else if (/^\d+,\d{1,2}$/.test(text)) {
    normalized = text.replace(",", ".");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return "invalid";
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return "invalid";
  return Math.round(value * 100) / 100;
}

export interface PayFieldInput {
  amount: string;
  amountMax: string;
  currency: string;
  period: string;
}

export type PayValidation =
  | { ok: true; pay: Required<Pick<StructuredPay, "currency" | "period">> & StructuredPay }
  | { ok: false; error: string };

/**
 * Validate the pay fields from the job form. Pay is optional: leaving
 * both amounts empty is fine (no structured pay). A max without a min,
 * an unparseable amount, or max below min is refused with a clear error.
 */
export function validatePayFields(input: PayFieldInput): PayValidation {
  const amount = parsePayAmount(input.amount);
  const amountMax = parsePayAmount(input.amountMax);
  if (amount === "invalid") {
    return { ok: false, error: "Pay amount must be a number, for example 14.50 or 3000." };
  }
  if (amountMax === "invalid") {
    return { ok: false, error: "Pay maximum must be a number, for example 4000." };
  }
  if (amount === null && amountMax !== null) {
    return { ok: false, error: "Add the lower pay amount too, or clear the maximum." };
  }
  if (amount !== null && amountMax !== null && amountMax < amount) {
    return { ok: false, error: "Pay maximum must be higher than the pay amount." };
  }
  const currency = PAY_CURRENCIES.includes(normalizeCurrencyCode(input.currency))
    ? normalizeCurrencyCode(input.currency)
    : DEFAULT_CURRENCY;
  const period: PayPeriod = isPayPeriod(input.period) ? input.period : "month";
  return {
    ok: true,
    pay: { amount, amountMax, currency, period },
  };
}
