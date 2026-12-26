import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { defaultPermissions, effectivePermissions } from "./adminRoles";
import { toCsv } from "./adminDashboard";

describe("admin roles", () => {
  it("owner full, admin cannot manage admins", () => {
    expect(Object.values(defaultPermissions("owner")).every(Boolean)).toBe(true);
    expect(defaultPermissions("admin").admins_manage).toBe(false);
    expect(defaultPermissions("admin").users_delete).toBe(true);
  });

  it("moderator reports, block and hide, but no delete or contact", () => {
    const p = defaultPermissions("moderator");
    expect(p.reports_manage).toBe(true);
    expect(p.users_block).toBe(true);
    expect(p.jobs_manage).toBe(true);
    expect(p.users_delete).toBe(false);
    expect(p.users_contact_view).toBe(false);
    expect(p.support_manage).toBe(false);
  });

  it("support hire only support, no block, delete or private contact", () => {
    const p = defaultPermissions("support");
    expect(p.support_manage).toBe(true);
    expect(p.users_block).toBe(false);
    expect(p.users_delete).toBe(false);
    expect(p.users_contact_view).toBe(false);
    expect(p.users_view).toBe(false);
    expect(p.export_data).toBe(false);
  });

  it("viewer is read only", () => {
    const p = defaultPermissions("viewer");
    expect(p.stats_view).toBe(true);
    expect(p.users_view).toBe(true);
    expect(p.users_block).toBe(false);
    expect(p.jobs_manage).toBe(false);
    expect(p.support_manage).toBe(false);
  });

  it("custom toggles apply but hard caps cannot be lifted", () => {
    const support = effectivePermissions("support", {
      users_contact_view: true, users_block: true, users_delete: true,
      admins_manage: true,
    });
    // Contact details only when the owner explicitly grants them.
    expect(support.users_contact_view).toBe(true);
    expect(support.users_block).toBe(false);
    expect(support.users_delete).toBe(false);
    expect(support.admins_manage).toBe(false);
    const viewer = effectivePermissions("viewer", { export_data: true });
    expect(viewer.export_data).toBe(true);
  });

  it("csv export quotes commas and quotes", () => {
    expect(toCsv(
      [{ name: 'Ali "A", khan', email: "a@b.com" }],
      [["name", "Name"], ["email", "Email"]],
    )).toBe('Name,Email\n"Ali ""A"", khan",a@b.com');
  });

  it("migration enforces roles, expiry and support caps server side", () => {
    const sql = readFileSync(
      "supabase/migrations/20261226130000_admin_dashboard_v2.sql", "utf8",
    );
    for (const text of [
      "access_expires_at", "admin_has_permission", "admin_set_role",
      "admin_support_lookup", "admin_profiles_overview",
      "The last owner cannot be removed",
      "You cannot remove your own admin access",
      "users_contact_view",
    ]) {
      expect(sql).toContain(text);
    }
    expect(sql).toContain("'support'");
    expect(sql).toContain("'moderator'");
    expect(sql).toContain("'viewer'");
  });
});
