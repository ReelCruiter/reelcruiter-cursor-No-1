import { describe, it, expect } from "vitest";
import {
  formatStructuredPay,
  displayPay,
  parsePayAmount,
  validatePayFields,
} from "./jobPay";

describe("formatStructuredPay", () => {
  it("formats hourly pay with cents", () => {
    expect(formatStructuredPay({ amount: 14.5, currency: "EUR", period: "hour" })).toBe(
      "€14.50/hour",
    );
  });

  it("formats monthly pay with thousands separators", () => {
    expect(formatStructuredPay({ amount: 3000, currency: "EUR", period: "month" })).toBe(
      "€3,000/month",
    );
  });

  it("formats a range when max is higher", () => {
    expect(
      formatStructuredPay({ amount: 3000, amountMax: 4000, currency: "EUR", period: "month" }),
    ).toBe("€3,000 to €4,000/month");
  });

  it("defaults currency to EUR and period to month", () => {
    expect(formatStructuredPay({ amount: 2500 })).toBe("€2,500/month");
  });

  it("returns empty without a usable amount", () => {
    expect(formatStructuredPay({})).toBe("");
    expect(formatStructuredPay({ amount: 0 })).toBe("");
    expect(formatStructuredPay({ amount: null, amountMax: 4000 })).toBe("");
  });
});

describe("displayPay", () => {
  it("prefers structured pay over legacy text", () => {
    expect(displayPay({ salary: "old text", payAmount: 3000, payPeriod: "month" })).toBe(
      "€3,000/month",
    );
  });

  it("falls back to legacy free-text salary", () => {
    expect(displayPay({ salary: "€80k to €120k" })).toBe("€80k to €120k");
    expect(displayPay({})).toBe("");
  });
});

describe("parsePayAmount", () => {
  it("parses plain and decimal amounts", () => {
    expect(parsePayAmount("14.50")).toBe(14.5);
    expect(parsePayAmount("14,50")).toBe(14.5);
    expect(parsePayAmount("3000")).toBe(3000);
  });

  it("parses thousands separators and currency symbols", () => {
    expect(parsePayAmount("3,000")).toBe(3000);
    expect(parsePayAmount("€3.000")).toBe(3000);
    expect(parsePayAmount("1,234,567")).toBe(1234567);
  });

  it("treats empty as null and junk as invalid", () => {
    expect(parsePayAmount("")).toBeNull();
    expect(parsePayAmount("  ")).toBeNull();
    expect(parsePayAmount("abc")).toBe("invalid");
    expect(parsePayAmount("-5")).toBe("invalid");
    expect(parsePayAmount("0")).toBe("invalid");
    expect(parsePayAmount("14.505")).toBe("invalid");
  });
});

describe("validatePayFields", () => {
  it("accepts empty pay (optional)", () => {
    const res = validatePayFields({ amount: "", amountMax: "", currency: "EUR", period: "month" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.pay.amount).toBeNull();
  });

  it("accepts a valid range", () => {
    const res = validatePayFields({
      amount: "3000",
      amountMax: "4000",
      currency: "EUR",
      period: "month",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.pay.amount).toBe(3000);
      expect(res.pay.amountMax).toBe(4000);
    }
  });

  it("refuses max below min and max without min", () => {
    expect(
      validatePayFields({ amount: "4000", amountMax: "3000", currency: "EUR", period: "month" }).ok,
    ).toBe(false);
    expect(
      validatePayFields({ amount: "", amountMax: "3000", currency: "EUR", period: "month" }).ok,
    ).toBe(false);
  });

  it("refuses unparseable amounts with a clear error", () => {
    const res = validatePayFields({
      amount: "lots",
      amountMax: "",
      currency: "EUR",
      period: "hour",
    });
    expect(res.ok).toBe(false);
    if (res.ok === false) expect(res.error).toMatch(/number/);
  });
});
