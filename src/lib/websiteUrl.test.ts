import { describe, it, expect } from "vitest";
import { normalizeWebsiteUrl, isValidWebsiteUrl } from "./websiteUrl";
import { validateProfileSave } from "./profileValidation";

describe("normalizeWebsiteUrl", () => {
  it("accepts a full URL", () => {
    const res = normalizeWebsiteUrl("https://acme.com/about");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.url).toBe("https://acme.com/about");
  });

  it("normalises a bare domain to https", () => {
    const res = normalizeWebsiteUrl("acme.com");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.url).toBe("https://acme.com/");
  });

  it("treats empty as no website", () => {
    expect(normalizeWebsiteUrl("")).toEqual({ ok: true, url: null });
    expect(normalizeWebsiteUrl("  ")).toEqual({ ok: true, url: null });
    expect(normalizeWebsiteUrl(null)).toEqual({ ok: true, url: null });
  });

  it("refuses the audit case and other junk", () => {
    expect(normalizeWebsiteUrl("not a url").ok).toBe(false);
    expect(normalizeWebsiteUrl("notaurl").ok).toBe(false);
    expect(normalizeWebsiteUrl("http://").ok).toBe(false);
    expect(normalizeWebsiteUrl("acme").ok).toBe(false);
    expect(normalizeWebsiteUrl("acme.c").ok).toBe(false);
    expect(isValidWebsiteUrl("https://example.co.uk")).toBe(true);
  });
});

describe("validateProfileSave", () => {
  it("refuses an empty name instead of saving", () => {
    const res = validateProfileSave({ name: "   " });
    expect(res.ok).toBe(false);
    if (res.ok === false) expect(res.error).toMatch(/name/);
  });

  it("refuses an invalid company website", () => {
    const res = validateProfileSave({ name: "Sara", companyWebsite: "not a url" });
    expect(res.ok).toBe(false);
  });

  it("trims the name and normalises the website", () => {
    const res = validateProfileSave({ name: "  Sara  ", companyWebsite: "acme.com" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.name).toBe("Sara");
      expect(res.companyWebsite).toBe("https://acme.com/");
    }
  });
});
