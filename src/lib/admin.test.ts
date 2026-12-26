import { describe, expect, it } from "vitest";
import { isAdminEmail, plainStatus } from "./admin";

describe("admin allowlist", () => {
  it("only Muhammad accounts are admin", () => {
    expect(isAdminEmail("mabbas89k@gmail.com")).toBe(true);
    expect(isAdminEmail(" Support@Reelcruiter.com ")).toBe(true);
    expect(isAdminEmail("someone@example.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    expect(isAdminEmail(undefined)).toBe(false);
  });
  it("plain status words", () => {
    expect(plainStatus("pending")).toBe("Open");
    expect(plainStatus("resolved")).toBe("Done");
    expect(plainStatus(null)).toBe("Open");
  });
});
