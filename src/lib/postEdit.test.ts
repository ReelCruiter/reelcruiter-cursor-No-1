import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildFeedPostUpdate,
  captionFieldsFromPost,
  editablePostKind,
  editPostHeading,
  joinCaptionAndHashtags,
  openToWorkFieldsFromPost,
  splitCaptionAndHashtags,
} from "@/lib/postEdit";
import type { DbPostRow } from "@/lib/posts";

const row = (patch: Partial<DbPostRow>): DbPostRow =>
  ({
    id: "post-1",
    user_id: "user-1",
    tag: "hiring",
    job_title: "Example workplace video",
    description: "Show candidates your team.\n\n#culture #amsterdam",
    category: null,
    job_type: null,
    salary: null,
    city: null,
    country: null,
    video_url: "user-1/old.mp4",
    thumbnail_url: "user-1/old.jpg",
    is_public: true,
    hidden_from_feed: false,
    created_at: "2026-12-27T00:00:00Z",
    post_kind: "workplace",
    is_workplace_video: true,
    ...patch,
  }) as DbPostRow;

describe("post edit kind routing", () => {
  it("workplace posts edit as workplace, never as a job", () => {
    expect(editablePostKind(row({}))).toBe("workplace");
    expect(editPostHeading("workplace").title).toBe("Edit workplace post");
    // Legacy workplace row: no post_kind, flag + hiring tag.
    expect(editablePostKind(row({ post_kind: null }))).toBe("workplace");
  });

  it("community and open-to-work keep their own forms", () => {
    expect(
      editablePostKind(row({ post_kind: "community", is_workplace_video: false })),
    ).toBe("community");
    expect(
      editablePostKind(
        row({ post_kind: "open_to_work", tag: "job-seeker", is_workplace_video: false }),
      ),
    ).toBe("open_to_work");
    expect(editPostHeading("community").title).toBe("Edit community post");
    expect(editPostHeading("open_to_work").title).toBe("Edit open to work post");
  });

  it("real jobs still edit as jobs", () => {
    expect(
      editablePostKind(row({ post_kind: "hiring", is_workplace_video: false })),
    ).toBe("hiring");
    expect(
      editablePostKind(row({ post_kind: null, is_workplace_video: false })),
    ).toBe("hiring");
    expect(editPostHeading("hiring").title).toBe("Edit job");
  });

  it("upload page routes edit by kind instead of forcing hiring", () => {
    const upload = readFileSync("src/pages/Upload.tsx", "utf8");
    expect(upload).not.toContain('mode === "hiring" || !!editId');
    expect(upload).not.toContain('setTab("hiring")');
    expect(upload).toContain("<WorkplaceVideoForm editPost={editPost} />");
    expect(upload).toContain("<OpenToWorkForm editPost={editPost} />");
    expect(upload).toContain("editPost={editPost}");
    expect(upload).toContain("editablePostKind(editPost)");
  });
});

describe("non-job edit update payload", () => {
  it("workplace save needs no location and writes no job fields", () => {
    const updates = buildFeedPostUpdate({
      kind: "workplace",
      caption: "Tour our cafe and meet the team.",
      hashtags: "culture amsterdam",
    });
    expect(updates).toEqual({
      job_title: "Tour our cafe and meet the team",
      description: "Tour our cafe and meet the team.\n\n#culture #amsterdam",
      post_kind: "workplace",
      is_workplace_video: true,
    });
    expect(updates).not.toHaveProperty("city");
    expect(updates).not.toHaveProperty("country");
    expect(updates).not.toHaveProperty("category");
    expect(updates).not.toHaveProperty("job_type");
    expect(updates).not.toHaveProperty("salary");
  });

  it("community save also omits location and job fields", () => {
    const updates = buildFeedPostUpdate({
      kind: "community",
      caption: "Advice for first interviews.",
      hashtags: "",
    });
    expect(updates.post_kind).toBe("community");
    expect(updates).not.toHaveProperty("city");
    expect(updates).not.toHaveProperty("country");
    expect(updates).not.toHaveProperty("is_workplace_video");
  });

  it("open-to-work location stays optional and preserved when supplied", () => {
    const withoutLocation = buildFeedPostUpdate({
      kind: "open_to_work",
      caption: "Open to barista work.",
      hashtags: "barista",
      desiredRole: "Barista",
      city: "",
      country: "",
      preferredLocation: "Amsterdam, Netherlands",
      jobTypes: ["part-time"],
      immediateStart: true,
      salaryExpectation: "€15/hr",
    });
    expect(withoutLocation.city).toBeNull();
    expect(withoutLocation.country).toBeNull();
    expect(withoutLocation.preferred_location).toBe("Amsterdam, Netherlands");
    expect(withoutLocation.job_type).toBe("part-time");
  });

  it("updateFeedPost replaces video only when a new file is picked", () => {
    const posts = readFileSync("src/lib/posts.ts", "utf8");
    const updateFeedPost = posts.slice(posts.indexOf("export async function updateFeedPost"));
    expect(updateFeedPost).toContain("buildFeedPostUpdate(input)");
    expect(updateFeedPost).toContain("if (input.videoFile)");
    expect(updateFeedPost).toContain("updates.video_url = upload.videoUrl");
    expect(updateFeedPost).not.toContain("Please add a location");
    expect(updateFeedPost).not.toContain("city:");
  });
});

describe("caption preservation", () => {
  it("splits and rejoins caption plus hashtags", () => {
    expect(splitCaptionAndHashtags("Hello team.\n\n#culture #amsterdam")).toEqual({
      caption: "Hello team.",
      hashtags: "culture amsterdam",
    });
    expect(joinCaptionAndHashtags("Hello team.", "culture amsterdam")).toBe(
      "Hello team.\n\n#culture #amsterdam",
    );
    expect(captionFieldsFromPost(row({}))).toEqual({
      caption: "Show candidates your team.",
      hashtags: "culture amsterdam",
    });
  });

  it("hashtags inside the caption are not stripped", () => {
    expect(splitCaptionAndHashtags("We love #coffee and people.")).toEqual({
      caption: "We love #coffee and people.",
      hashtags: "",
    });
  });

  it("open-to-work fields load from the stored post", () => {
    const fields = openToWorkFieldsFromPost(
      row({
        post_kind: "open_to_work",
        tag: "job-seeker",
        is_workplace_video: false,
        description: "Open to cafe work.\n\n#barista",
        desired_role: "Barista",
        city: "Amsterdam",
        country: "Netherlands",
        job_type: "part-time,full-time" as DbPostRow["job_type"],
        immediate_start: true,
        salary: "€15 to €18/hr",
      }),
    );
    expect(fields.caption).toBe("Open to cafe work.");
    expect(fields.hashtags).toBe("barista");
    expect(fields.desiredRole).toBe("Barista");
    expect(fields.city).toBe("Amsterdam");
    expect(fields.jobTypes).toEqual(["part-time", "full-time"]);
    expect(fields.immediate).toBe(true);
    expect(fields.salaryMin).toBe("15");
    expect(fields.salaryMax).toBe("18");
    expect(fields.salaryCurrency).toBe("EUR");
    expect(fields.salaryPeriod).toBe("hour");
  });
});
