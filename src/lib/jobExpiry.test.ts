import { describe, it, expect } from "vitest";
import {
  jobExpiresAt,
  isJobExpired,
  daysUntilExpiry,
  expiryForNewJob,
  freshExpiryIso,
} from "./jobExpiry";

const NOW = new Date("2026-12-19T12:00:00");

describe("jobExpiresAt", () => {
  it("prefers explicit expires_at", () => {
    const d = jobExpiresAt({
      expiresAt: "2027-02-01T00:00:00.000Z",
      deadline: "2026-12-25",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    expect(d?.toISOString()).toBe("2027-02-01T00:00:00.000Z");
  });

  it("falls back to the deadline (end of that day)", () => {
    const d = jobExpiresAt({ deadline: "2026-12-25", createdAt: "2026-12-01T00:00:00" });
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(11);
    expect(d?.getDate()).toBe(25);
    expect(d?.getHours()).toBe(23);
  });

  it("falls back to 30 days after creation", () => {
    const d = jobExpiresAt({ createdAt: "2026-12-01T09:00:00" });
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(11);
    expect(d?.getDate()).toBe(31);
  });

  it("returns null when nothing is known", () => {
    expect(jobExpiresAt({})).toBeNull();
    expect(jobExpiresAt({ deadline: "not-a-date" })).toBeNull();
  });
});

describe("isJobExpired", () => {
  it("is true once the expiry instant has passed", () => {
    expect(isJobExpired({ createdAt: "2026-11-01T09:00:00" }, NOW)).toBe(true);
    expect(isJobExpired({ deadline: "2026-12-18" }, NOW)).toBe(true);
  });

  it("is false while the job is still live", () => {
    expect(isJobExpired({ createdAt: "2026-12-10T09:00:00" }, NOW)).toBe(false);
    expect(isJobExpired({ deadline: "2026-12-19" }, NOW)).toBe(false);
    expect(isJobExpired({}, NOW)).toBe(false);
  });
});

describe("daysUntilExpiry", () => {
  it("counts whole days and goes negative after expiry", () => {
    expect(daysUntilExpiry({ deadline: "2026-12-25" }, NOW)).toBe(7);
    expect(daysUntilExpiry({ deadline: "2026-12-18" }, NOW)).toBeLessThan(0);
    expect(daysUntilExpiry({}, NOW)).toBeNull();
  });
});

describe("fresh expiry", () => {
  it("extends 30 days from now", () => {
    const d = new Date(freshExpiryIso(NOW));
    expect(d.getFullYear()).toBe(2027);
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(18);
  });

  it("new job uses its deadline when set", () => {
    const d = new Date(expiryForNewJob("2027-01-10", NOW));
    expect(d.getMonth()).toBe(0);
    expect(d.getDate()).toBe(10);
    const fallback = new Date(expiryForNewJob(null, NOW));
    expect(fallback.getDate()).toBe(18);
  });
});
