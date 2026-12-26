import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  checkIsAdmin,
  isAdminEmail,
  matchesTicketFilter,
  plainStatus,
  setUserBlocked,
  withoutNewColumns,
} from "./admin";

describe("admin allowlist", () => {
  it("only Muhammad accounts are admin", () => {
    expect(isAdminEmail("mabbas89k@gmail.com")).toBe(true);
    expect(isAdminEmail(" Support@Reelcruiter.com ")).toBe(true);
    expect(isAdminEmail("someone@example.com")).toBe(false);
    expect(isAdminEmail(null)).toBe(false);
    expect(isAdminEmail(undefined)).toBe(false);
  });
  it("drops migration-only columns for pre-migration retry", () => {
    expect(withoutNewColumns("id,user_id,full_name,is_suspended,created_at"))
      .toBe("id,user_id,full_name,is_suspended,created_at");
    expect(withoutNewColumns("id,name,email,subject,message,status,created_at"))
      .toBe("id,name,email,subject,message,created_at");
    expect(withoutNewColumns("id,job_title,city")).toBe("id,job_title,city");
  });
  it("ticket filter matches open tickets whatever the casing", () => {
    // Regression 2026-12-26: filter state started as "open" while
    // plainStatus returns "Open", so Open only showed nothing.
    expect(matchesTicketFilter("open", "Open")).toBe(true);
    expect(matchesTicketFilter("open", "open")).toBe(true);
    expect(matchesTicketFilter(null, "Open")).toBe(true);
    expect(matchesTicketFilter("done", "Open")).toBe(false);
    expect(matchesTicketFilter("done", "Done")).toBe(true);
    expect(matchesTicketFilter("open", "all")).toBe(true);
    expect(matchesTicketFilter("done", "all")).toBe(true);
  });
  it("plain status words", () => {
    expect(plainStatus("pending")).toBe("Open");
    expect(plainStatus("resolved")).toBe("Done");
    expect(plainStatus(null)).toBe("Open");
  });
});

describe("admin RPCs (server-side, not email claim)", () => {
  it("checkIsAdmin uses the is_admin RPC and fails closed on error", async () => {
    const ok = vi.fn(async () => ({ data: true, error: null }));
    await expect(checkIsAdmin({ rpc: ok })).resolves.toEqual({
      isAdmin: true,
      error: null,
    });
    expect(ok).toHaveBeenCalledWith("is_admin");

    const denied = vi.fn(async () => ({ data: false, error: null }));
    await expect(checkIsAdmin({ rpc: denied })).resolves.toEqual({
      isAdmin: false,
      error: null,
    });

    const broken = vi.fn(async () => ({
      data: null,
      error: { message: "rpc down" },
    }));
    await expect(checkIsAdmin({ rpc: broken })).resolves.toEqual({
      isAdmin: false,
      error: "rpc down",
    });
  });

  it("setUserBlocked calls admin_set_user_blocked with p_user_id/p_blocked", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    await expect(setUserBlocked({ rpc }, "user-1", true)).resolves.toEqual({
      error: null,
    });
    expect(rpc).toHaveBeenCalledWith("admin_set_user_blocked", {
      p_user_id: "user-1",
      p_blocked: true,
    });
  });

  it("Admin page gates on the RPC and says blocked means hidden", () => {
    const src = readFileSync("src/pages/Admin.tsx", "utf8");
    expect(src).toContain("checkIsAdmin(db)");
    expect(src).not.toContain("isAdminEmail");
    expect(src).toContain("setUserBlocked(db, u.user_id, !u.is_suspended)");
    expect(src).not.toContain('update({ is_suspended');
    expect(src).toContain("hidden and cannot post, apply or message");
  });
});
