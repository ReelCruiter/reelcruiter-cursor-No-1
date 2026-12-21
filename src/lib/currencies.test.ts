import { describe, expect, it } from "vitest";
import {
  CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  currencyOptionLabel,
  currencySymbolFor,
  detectCurrencyFromText,
  normalizeCurrencyCode,
  resolvePayCurrencyCode,
} from "./currencies";
import { PAY_CURRENCIES, formatStructuredPay, validatePayFields } from "./jobPay";

const REQUIRED = [
  "EUR", "USD", "GBP", "CHF", "PLN", "SEK", "NOK", "DKK", "CZK", "HUF",
  "RON", "BGN", "TRY", "AED", "SAR", "QAR", "INR", "PKR", "BDT", "PHP",
  "IDR", "AUD", "CAD", "NZD", "JPY", "CNY", "ZAR", "NGN", "KES", "EGP",
  "MAD", "BRL", "MXN",
];

describe("shared currency list", () => {
  it("contains every required currency, EUR first", () => {
    for (const code of REQUIRED) {
      expect(CURRENCY_CODES).toContain(code);
    }
    expect(CURRENCY_CODES[0]).toBe("EUR");
    expect(CURRENCIES).toHaveLength(REQUIRED.length);
  });

  it("defaults to euros for new entries", () => {
    expect(DEFAULT_CURRENCY).toBe("EUR");
    expect(normalizeCurrencyCode(null)).toBe("EUR");
    expect(normalizeCurrencyCode("")).toBe("EUR");
    expect(normalizeCurrencyCode(undefined)).toBe("EUR");
  });

  it("labels options with code and symbol", () => {
    expect(currencyOptionLabel("EUR")).toBe("EUR (€)");
    expect(currencyOptionLabel("USD")).toBe("USD ($)");
    expect(currencyOptionLabel("CHF")).toBe("CHF (Swiss franc)");
  });
});

describe("legacy value mapping", () => {
  it("maps bare symbols to codes", () => {
    expect(normalizeCurrencyCode("$")).toBe("USD");
    expect(normalizeCurrencyCode("€")).toBe("EUR");
    expect(normalizeCurrencyCode("£")).toBe("GBP");
    expect(normalizeCurrencyCode("₹")).toBe("INR");
    expect(normalizeCurrencyCode("A$")).toBe("AUD");
    expect(normalizeCurrencyCode("C$")).toBe("CAD");
  });

  it("maps codes case-insensitively and keeps unknown codes", () => {
    expect(normalizeCurrencyCode("usd")).toBe("USD");
    expect(normalizeCurrencyCode(" EUR ")).toBe("EUR");
    expect(normalizeCurrencyCode("XYZ")).toBe("XYZ");
    expect(normalizeCurrencyCode("nonsense")).toBe("EUR");
  });

  it("gives the right symbol for codes and legacy symbols alike", () => {
    expect(currencySymbolFor("USD")).toBe("$");
    expect(currencySymbolFor("$")).toBe("$");
    expect(currencySymbolFor("EUR")).toBe("€");
    expect(currencySymbolFor("€")).toBe("€");
    expect(currencySymbolFor("PKR")).toBe("Rs");
    expect(currencySymbolFor("XYZ")).toBe("XYZ ");
  });
});

describe("pay display follows the stored currency", () => {
  it("formats structured pay with the selected currency symbol", () => {
    expect(formatStructuredPay({ amount: 3000, currency: "USD", period: "month" })).toBe(
      "$3,000/month",
    );
    expect(formatStructuredPay({ amount: 3000, currency: "PKR", period: "month" })).toBe(
      "Rs3,000/month",
    );
    expect(formatStructuredPay({ amount: 3000, currency: "$", period: "month" })).toBe(
      "$3,000/month",
    );
  });

  it("accepts every shared currency in pay validation", () => {
    expect(PAY_CURRENCIES).toEqual(CURRENCY_CODES);
    for (const code of REQUIRED) {
      const res = validatePayFields({ amount: "3000", amountMax: "", currency: code, period: "month" });
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.pay.currency).toBe(code);
    }
  });

  it("normalizes a legacy symbol currency in pay validation", () => {
    const res = validatePayFields({ amount: "3000", amountMax: "", currency: "$", period: "month" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.pay.currency).toBe("USD");
  });
});

describe("legacy salary text detection", () => {
  it("detects symbols and codes in old salary text", () => {
    expect(detectCurrencyFromText("$60k to $90k/yr")).toBe("USD");
    expect(detectCurrencyFromText("€80k to €120k")).toBe("EUR");
    expect(detectCurrencyFromText("A$70k/yr")).toBe("AUD");
    expect(detectCurrencyFromText("PKR 150k/mo")).toBe("PKR");
    expect(detectCurrencyFromText("Competitive salary")).toBe("EUR");
    expect(detectCurrencyFromText(null)).toBe("EUR");
  });

  it("prefers structured currency over salary text for the icon", () => {
    expect(resolvePayCurrencyCode({ payCurrency: "GBP", salary: "$60k" })).toBe("GBP");
    expect(resolvePayCurrencyCode({ payCurrency: null, salary: "$60k/yr" })).toBe("USD");
    expect(resolvePayCurrencyCode({ payCurrency: "$", salary: null })).toBe("USD");
    expect(resolvePayCurrencyCode({})).toBe("EUR");
  });
});
