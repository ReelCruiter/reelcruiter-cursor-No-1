import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Step 1.4/1.4b: the legal pages describe Muhammad's real situation
 * (private individual during the free pilot, no KvK registration yet,
 * no published home address), carry no fill-in placeholders, and only
 * promise controls that actually exist (Download my data, 18+ gate,
 * 28-day deletion, account deletion).
 */
describe("legal pages (Step 1.4)", () => {
  const privacy = readFileSync("src/pages/legal/Privacy.tsx", "utf8");
  const terms = readFileSync("src/pages/legal/Terms.tsx", "utf8");

  it("has no fill-in placeholders left on either page", () => {
    for (const marker of [
      "[LEGAL NAME]",
      "[NUMBER]",
      "[ADDRESS]",
      "[DATE]",
      "[CITY]",
      "[EMAIL PROVIDER]",
      "[EU/EEA region",
      "[privacy@reelcruiter.com]",
      "[support@reelcruiter.com]",
      "[30]",
      "[90]",
      "[12]",
      "KvK",
    ]) {
      expect(privacy).not.toContain(marker);
      expect(terms).not.toContain(marker);
    }
  });

  it("names the real operator and contact route", () => {
    for (const page of [privacy, terms]) {
      expect(page).toContain("Muhammad Abbas");
      expect(page).toContain("private");
      expect(page).toContain("individual");
      expect(page).toContain("/contact");
    }
    expect(privacy).toContain("26 December 2026");
    // Step 4.3 rewrote the Fees clause, so Terms carries the newer date.
    expect(terms).toContain("19 December 2026");
    expect(privacy).toContain("EU (Ireland)");
  });

  it("terms fees clause promises notice and consent, with no prices (Step 4.3)", () => {
    expect(terms).toContain("free to use during our pilot");
    expect(terms).toContain("may introduce paid plans for employers");
    expect(terms).toContain("announce it in advance");
    expect(terms).toContain("no one will ever be charged without first agreeing to a paid");
    expect(terms).toContain("Job seekers will remain free");
    // Muhammad's rule: no prices or amounts anywhere in the Terms yet.
    expect(terms).not.toContain("€");
    expect(terms).not.toContain("99");
    expect(terms).not.toContain("149");
  });

  it("privacy page matches the real Step 1.2/1.4 behaviour", () => {
    expect(privacy).toContain("date of birth is never shown to employers");
    expect(privacy).toContain("active application");
    // CV preview model (2026-12-20): preview copy hides contact
    // details; the full CV opens on application.
    expect(privacy).toContain("preview copy with your phone number and email address hidden");
    expect(privacy).toContain("signed-out visitors cannot open any CV");
    expect(privacy).toContain("Download my data");
    expect(privacy).toContain("28 days after the decision");
    expect(privacy).toContain("18 or older");
    // The 18+ rule gives its reason instead of reading like adult content.
    expect(privacy).toContain("accounts are for adults");
    expect(privacy).not.toContain("for people aged");
    for (const name of ["Supabase", "Vercel", "Resend", "Groq", "Cerebras", "OpenAI", "push service", "Namecheap Private Email"]) {
      expect(privacy).toContain(name);
    }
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
    // The 18+ rule gives its reason instead of reading like adult content.
    expect(terms).toContain("accounts are for adults");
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
