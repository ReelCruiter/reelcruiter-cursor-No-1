import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { extractContactFromText, phoneHref } from "./resumeContact";
import { resumePreviewKind } from "./resumeFileMeta";
import { experienceDisplayTitle } from "./experienceDates";

describe("unlocked contact extraction (audit 2026-12-25)", () => {
  it("finds email and labelled phone in CV header text", () => {
    const text = [
      "Lotte Jansen",
      "Amsterdam, Netherlands",
      "lotte.jansen@example.com | Phone: +31 6 1234 5678",
      "EXPERIENCE",
      "Floor Supervisor, Brasserie Noord, 03.2022 - Present",
    ].join("\n");
    expect(extractContactFromText(text)).toEqual({
      email: "lotte.jansen@example.com",
      phone: "+31 6 1234 5678",
    });
  });

  it("never mistakes a date range for a phone number", () => {
    const text = [
      "Magdalena Zielinska",
      "Kraków, Polska",
      "Waitress, Restauracja Stare Miasto, 08.2023 - 12.2025",
      "Shop Assistant, Sklep Anna, 2019 - 2021",
    ].join("\n");
    expect(extractContactFromText(text)).toEqual({ email: null, phone: null });
  });

  it("finds an unlabelled Dutch mobile", () => {
    const text = "Sanne Vermeer\n06-87654321\nsanne@example.nl";
    const contact = extractContactFromText(text);
    expect(contact.email).toBe("sanne@example.nl");
    expect(contact.phone).toContain("87654321");
  });

  it("phoneHref keeps only dialable characters", () => {
    expect(phoneHref("+31 (0)6 1234-5678")).toBe("tel:+310612345678");
  });
});

describe("text CV preview kind (audit 2026-12-25)", () => {
  it("DOCX/TXT/HTML originals render as text, blurred copy stays PDF", () => {
    expect(resumePreviewKind("cv.docx", "user1/resume-123__cv.docx")).toBe("text");
    expect(resumePreviewKind("cv.txt")).toBe("text");
    expect(resumePreviewKind("cv.html")).toBe("text");
    // Owner public view passes the original name with the blurred
    // PDF path: the PDF copy must win.
    expect(
      resumePreviewKind("cv.docx", "user1/resume-blurred-123.pdf"),
    ).toBe("pdf");
    expect(resumePreviewKind("Resume preview.pdf")).toBe("pdf");
  });
});

describe("blank experience title fallback", () => {
  it("falls back to company, then Experience", () => {
    expect(experienceDisplayTitle({ title: "Barista", company: "Cafe" })).toBe("Barista");
    expect(experienceDisplayTitle({ title: "  ", company: "Roni's Cafe" })).toBe("Roni's Cafe");
    expect(experienceDisplayTitle({ title: "", company: "" })).toBe("Experience");
    expect(experienceDisplayTitle({})).toBe("Experience");
  });
});
