import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Step 1.4: the legal pages must carry the draft text with every
 * fill-before-launch placeholder still visible, and must only promise
 * controls that actually exist (Download my data, 18+ gate, 28-day
 * deletion, account deletion).
 */
describe("legal pages (Step 1.4)", () => {
  const privacy = readFileSync("src/pages/legal/Privacy.tsx", "utf8");
  const terms = readFileSync("src/pages/legal/Terms.tsx", "utf8");

  it("keeps every legal placeholder visible for Muhammad to fill", () => {
    for (const marker of ["[LEGAL NAME]", "[NUMBER]", "[ADDRESS]", "[privacy@reelcruiter.com]", "[DATE]"]) {
      expect(privacy).toContain(marker);
    }
    expect(privacy).toContain("[EU/EEA region");
    expect(privacy).toContain("[EMAIL PROVIDER]");
    for (const marker of ["[LEGAL NAME]", "[NUMBER]", "[ADDRESS]", "[CITY]", "[support@reelcruiter.com]"]) {
      expect(terms).toContain(marker);
    }
  });

  it("privacy page matches the real Step 1.2/1.4 behaviour", () => {
    expect(privacy).toContain("date of birth is never shown to employers");
    expect(privacy).toContain("active application");
    expect(privacy).toContain("Download my data");
    expect(privacy).toContain("28 days after the decision");
    expect(privacy).toContain("18 or older");
    expect(privacy).toContain("Supabase");
    expect(privacy).toContain("Autoriteit Persoonsgegevens");
    // The old policy promised controls that did not exist; the new text
    // must not promise a visibility setting that was never built.
    expect(privacy).not.toContain("Share contact details with employers");
    expect(privacy).not.toContain("Who can see my profile");
  });

  it("terms cover employer misuse, optional video and Dutch law", () => {
    expect(terms).toContain("only");
    expect(terms).toContain("assess that candidate for the job");
    expect(terms).toContain("video intro is optional");
    expect(terms).toContain("Netherlands");
    expect(terms).toContain("Delete account");
    expect(terms).toContain("18 or older");
  });

  it("the promised controls exist in code", () => {
    const settings = readFileSync("src/pages/Settings.tsx", "utf8");
    expect(settings).toContain("Download my data");
    expect(settings).toContain("Delete account");
    const signup = readFileSync("src/pages/SignUp.tsx", "utf8");
    expect(signup).toContain("checkDateOfBirth");
    expect(signup).toContain("age_verified");
    const migration = readFileSync(
      "supabase/migrations/20261218210000_step14_legal_controls.sql",
      "utf8"
    );
    expect(migration).toContain("age_verified");
    expect(migration).toContain("delete_expired_applications");
    expect(migration).toContain("28 days");
  });
});
