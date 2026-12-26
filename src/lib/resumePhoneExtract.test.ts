import { describe, expect, it } from "vitest";
import corpus from "./phoneCorpus.json";
import {
  extractContactDetails,
  extractEmailFromText,
  extractLinkedinFromText,
  extractPhonesFromText,
} from "./resumePhoneExtract";

interface CorpusCase {
  id: string;
  text: string;
  expected_e164: string | null;
  tier: string;
  region_hint: string | null;
  note: string;
}

const cases = corpus.cases as CorpusCase[];

describe("phone corpus (124 cases, 2026-12-26)", () => {
  it("covers exactly 124 cases", () => {
    expect(cases).toHaveLength(124);
  });

  for (const c of cases) {
    it(`${c.id} [${c.tier}] ${c.text}`, async () => {
      if (c.tier === "extract") {
        const phones = await extractPhonesFromText(c.text, c.region_hint);
        expect(phones[0]?.e164).toBe(c.expected_e164);
      } else if (c.tier === "reject") {
        const phones = await extractPhonesFromText(c.text, c.region_hint);
        expect(phones).toHaveLength(0);
      } else if (c.tier === "label-or-header-only") {
        // Bare ambiguous national numbers are never guessed...
        const bare = await extractPhonesFromText(c.text, null);
        expect(bare.map((p) => p.e164)).not.toContain(c.expected_e164);
        // ...but with the region hint a real CV header/location
        // provides, the same digits extract correctly.
        const hinted = await extractPhonesFromText(
          c.text,
          c.expected_e164?.startsWith("+48") ? "PL" : "ES",
        );
        expect(hinted[0]?.e164).toBe(c.expected_e164);
      } else if (c.tier === "ambiguous-needs-region") {
        const bare = await extractPhonesFromText(c.text, null);
        // No silent country guess for the ambiguous grouping.
        expect(bare).toHaveLength(0);
        const fr = await extractPhonesFromText(c.text, "FR");
        expect(fr[0]?.e164).toBe("+33612345678");
      }
    });
  }

  it("extensions ride along separately (P086-P088)", async () => {
    for (const id of ["P086", "P087", "P088"]) {
      const c = cases.find((x) => x.id === id)!;
      const phones = await extractPhonesFromText(c.text, c.region_hint);
      expect(phones[0]?.extension).toBe("89");
      expect(phones[0]?.href).toContain(";ext=89");
    }
  });

  it("two header numbers both show, mobile first (P089/P090)", async () => {
    const p089 = cases.find((x) => x.id === "P089")!;
    const phones089 = await extractPhonesFromText(p089.text, p089.region_hint);
    expect(phones089.map((p) => p.e164)).toEqual([
      "+31612345678",
      "+31201234567",
    ]);
    const p090 = cases.find((x) => x.id === "P090")!;
    const phones090 = await extractPhonesFromText(p090.text, p090.region_hint);
    expect(phones090.map((p) => p.e164)).toEqual([
      "+31612345678",
      "+48512345678",
    ]);
  });
});

describe("email extraction beyond the plain form", () => {
  it("plain, mailto, plus-addressing, subdomains, uppercase", () => {
    expect(extractEmailFromText("Mail: Lotte.Jansen+work@Mail.Example.co.uk.")).toBe(
      "lotte.jansen+work@mail.example.co.uk",
    );
    expect(extractEmailFromText("mailto:sanne@example.nl")).toBe("sanne@example.nl");
  });

  it("obfuscated [at]/[dot] and (at)/(dot) forms", () => {
    expect(extractEmailFromText("lotte [at] gmail [dot] com")).toBe("lotte@gmail.com");
    expect(extractEmailFromText("lotte(at)example(dot)nl")).toBe("lotte@example.nl");
    expect(extractEmailFromText("lotte at example dot com")).toBe("lotte@example.com");
  });

  it("never picks a noreply address over a personal one", () => {
    expect(
      extractEmailFromText("noreply@jobs.example.com\nlotte@example.com"),
    ).toBe("lotte@example.com");
  });
});

describe("LinkedIn and WhatsApp links", () => {
  it("normalizes LinkedIn URL variants", () => {
    expect(extractLinkedinFromText("linkedin.com/in/lotte-jansen-123")).toBe(
      "https://www.linkedin.com/in/lotte-jansen-123",
    );
    expect(
      extractLinkedinFromText("https://nl.linkedin.com/in/lotte-jansen/"),
    ).toBe("https://www.linkedin.com/in/lotte-jansen");
    expect(extractLinkedinFromText("www.linkedin.com/company/acme")).toBeNull();
  });

  it("wa.me link becomes a WhatsApp phone", async () => {
    const contact = await extractContactDetails(
      "Lotte Jansen\nAmsterdam\nhttps://wa.me/31612345678",
    );
    expect(contact.phones[0]?.e164).toBe("+31612345678");
    expect(contact.whatsappUrl).toBe("https://wa.me/31612345678");
  });

  it("WhatsApp-labelled number gets a wa.me link", async () => {
    const contact = await extractContactDetails(
      "WhatsApp: +48 512 345 678\nWarszawa, Polska",
    );
    expect(contact.phones[0]?.e164).toBe("+48512345678");
    expect(contact.whatsappUrl).toBe("https://wa.me/48512345678");
  });

  it("DOB line is never a phone, even beside a real one", async () => {
    const phones = await extractPhonesFromText(
      "Date of birth: 12-03-1995\nPhone: +31 6 1234 5678",
      "NL",
    );
    expect(phones.map((p) => p.e164)).toEqual(["+31612345678"]);
  });
});
