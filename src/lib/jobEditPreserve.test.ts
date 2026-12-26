import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Editing a job must not change its status or address
 * visibility: status lives in is_public/hidden_from_feed, and
 * the edit form once forced both to active/full, reactivating
 * paused and closed jobs on save.
 */
describe("job edit preserves status and address visibility", () => {
  const posts = readFileSync("src/lib/posts.ts", "utf8");
  const upload = readFileSync("src/pages/Upload.tsx", "utf8");
  const updatePost = posts.slice(posts.indexOf("export async function updatePost"));

  it("updatePost only writes status/visibility when told to", () => {
    expect(updatePost).toContain("if (input.isPublic !== undefined)");
    expect(updatePost).toContain("if (input.hiddenFromFeed !== undefined)");
    expect(updatePost).toContain("if (input.addressVisibility !== undefined)");
    expect(updatePost).not.toContain("is_public: input.isPublic,");
    expect(updatePost).not.toContain('address_visibility: input.addressVisibility || "full"');
  });

  it("the edit form sends neither, new jobs still start active and full", () => {
    const baseInput = upload.slice(
      upload.indexOf("const baseInput = {"),
      upload.indexOf("if (isEditing && editId)"),
    );
    expect(baseInput).not.toContain("isPublic");
    expect(baseInput).not.toContain("hiddenFromFeed");
    expect(baseInput).not.toContain("addressVisibility");
    const create = upload.slice(upload.indexOf("await createPost({"));
    expect(create).toContain("isPublic: true");
    expect(create).toContain('addressVisibility: "full"');
  });

  it("saving before the existing job loads is blocked", () => {
    expect(upload).toContain("isEditing && !editLoaded");
  });
});

describe("admin jobs count and errors", () => {
  const admin = readFileSync("src/pages/Admin.tsx", "utf8");

  it("Jobs counts hiring posts only, in count and list", () => {
    expect(admin).toContain('kindOrFilter("hiring")');
    // Headline numbers come from admin_stats(), which counts
    // hiring posts only in the database.
    expect(admin).toContain('db.rpc("admin_stats")');
    expect(admin).not.toContain('count("posts")');
  });

  it("load and action errors surface instead of reading as zero/empty", () => {
    expect(admin).toContain("loadErrors");
    expect(admin).toContain('role="alert"');
    expect(admin).toContain("error.message");
    expect(admin).not.toContain("return c ?? 0;");
  });
});
