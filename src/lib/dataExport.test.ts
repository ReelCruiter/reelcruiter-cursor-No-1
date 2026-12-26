import { describe, expect, it } from "vitest";
import { assembleExportData } from "./dataExportShape";

describe("assembleExportData (Step 1.4)", () => {
  it("shapes the export with account, sections and file links", () => {
    const result = assembleExportData({
      userId: "user-1",
      email: "me@example.com",
      profile: { full_name: "Test Person", bio: "Hello" },
      experiences: [{ title: "Barista" }],
      skills: [{ name: "Latte art" }],
      education: [],
      applicationsSent: [{ id: "app-1", status: "new" }],
      posts: [{ id: "post-1" }],
      applicationsReceived: [{ id: "app-2" }],
      conversations: [{ id: "conv-1" }],
      messages: [{ id: "msg-1", content: "Hi" }],
      files: [{ kind: "cv", label: "Your CV (PDF)", url: "https://example.com/signed" }],
      exportedAt: "2026-12-18T18:00:00.000Z",
    });

    expect(result.exported_at).toBe("2026-12-18T18:00:00.000Z");
    expect(result.account).toEqual({ user_id: "user-1", email: "me@example.com" });
    expect(result.profile).toEqual({ full_name: "Test Person", bio: "Hello" });
    expect(result.experiences).toHaveLength(1);
    expect(result.applications_sent).toHaveLength(1);
    expect(result.applications_received).toHaveLength(1);
    expect(result.messages).toHaveLength(1);
    expect(result.files[0].kind).toBe("cv");
    expect(result.notes.join(" ")).toContain("your account information");
  });

  it("handles an empty account without crashing", () => {
    const result = assembleExportData({
      userId: "user-2",
      email: null,
      profile: null,
      experiences: [],
      skills: [],
      education: [],
      applicationsSent: [],
      posts: [],
      applicationsReceived: [],
      conversations: [],
      messages: [],
      files: [],
    });
    expect(result.profile).toBeNull();
    expect(result.files).toEqual([]);
    expect(result.account.email).toBeNull();
  });
});
