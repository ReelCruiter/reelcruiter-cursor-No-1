import { describe, expect, it } from "vitest";
import { isAdminEmail, plainStatus, withoutNewColumns } from "./admin";

describe("admin allowlist", () => {
  it("only Muhammad accounts are admin", () => {
    expect(isAdminEmail("mabbas89k@gmail.com")).toBe(true);
    expect(isAdminEmail(" Support@Reelcruiter.com ")).toBe(true);
    expect(isAdminEmail("someone@example.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    expect(isAdminEmail(undefined)).toBe(false);
  });
  it("drops migration-only columns for pre-migration retry", () => {
    expect(withoutNewColumns("id,user_id,full_name,admin_blocked,created_at"))
      .toBe("id,user_id,full_name,created_at");
    expect(withoutNewColumns("id,name,email,subject,message,status,created_at"))
      .toBe("id,name,email,subject,message,created_at");
    expect(withoutNewColumns("id,job_title,city")).toBe("id,job_title,city");
  });
  it("plain status words", () => {
    expect(plainStatus("pending")).toBe("Open");
    expect(plainStatus("resolved")).toBe("Done");
    expect(plainStatus(null)).toBe("Open");
  });
});
