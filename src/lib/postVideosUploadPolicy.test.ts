import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  "supabase/migrations/20261227093000_post_videos_upload_policy.sql",
  "utf8",
);

describe("post-videos upload policy migration (2026-12-27 RLS fix)", () => {
  it("re-asserts the private bucket with video and thumbnail mime types", () => {
    expect(sql).toContain("'post-videos', 'post-videos', false, 52428800");
    expect(sql).toContain("'video/mp4'");
    expect(sql).toContain("'image/jpeg'");
  });

  it("owner upload/update/delete require first folder = auth.uid()", () => {
    expect(sql).toContain('"post videos owner upload"');
    expect(sql).toContain("FOR INSERT TO authenticated");
    expect(sql).toContain('"post videos owner update"');
    expect(sql).toContain('"post videos owner delete"');
    const ownerChecks = sql.match(
      /auth\.uid\(\)::text = \(storage\.foldername\(name\)\)\[1\]/g,
    );
    // upload WITH CHECK, update USING + WITH CHECK, delete USING
    expect(ownerChecks?.length).toBe(4);
  });

  it("signed-in read stays for playback signing, never public", () => {
    expect(sql).toContain('"post videos signed-in read"');
    expect(sql).toContain("FOR SELECT TO authenticated");
    expect(sql).not.toMatch(/FOR SELECT TO public/);
    expect(sql).not.toMatch(/FOR INSERT TO public/);
  });

  it("drops legacy policy names and verifies the insert policy landed", () => {
    expect(sql).toContain('"Users can upload videos to their own folder"');
    expect(sql).toContain('"Owners can upload post videos"');
    expect(sql).toContain("post videos owner upload policy missing");
  });
});
