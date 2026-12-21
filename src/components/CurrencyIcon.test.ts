import { describe, expect, it } from "vitest";
import { Banknote, DollarSign, Euro, PoundSterling } from "lucide-react";
import { currencyIconFor } from "./CurrencyIcon";

describe("currencyIconFor", () => {
  it("follows the selected currency", () => {
    expect(currencyIconFor("EUR")).toBe(Euro);
    expect(currencyIconFor("USD")).toBe(DollarSign);
    expect(currencyIconFor("GBP")).toBe(PoundSterling);
  });

  it("follows legacy stored symbols too", () => {
    expect(currencyIconFor("$")).toBe(DollarSign);
    expect(currencyIconFor("€")).toBe(Euro);
  });

  it("uses the banknote icon for currencies without a glyph, euro by default", () => {
    expect(currencyIconFor("PKR")).toBe(Banknote);
    expect(currencyIconFor(null)).toBe(Euro);
    expect(currencyIconFor(undefined)).toBe(Euro);
  });
});
