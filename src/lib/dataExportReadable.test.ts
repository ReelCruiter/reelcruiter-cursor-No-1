import { describe, expect, it } from "vitest";
import {
  applicationStatusText,
  buildReadableExportHtml,
  formatFriendlyDate,
  inviteStatusText,
  readablePay,
  type ReadableExportInput,
} from "./dataExportReadable";
import { assembleExportData } from "./dataExportShape";

const baseInput: ReadableExportInput = {
  exportedAt: "2026-12-20T12:00:00.000Z",
  profile: {
    fullName: "Emma Johnson",
    email: "emma@example.com",
    location: "Amsterdam, Netherlands",
    about: "Barista with five years of experience.",
    languages: ["Dutch", "English"],
    availability: "immediate",
    companyName: "",
    memberSince: "2026-11-02T09:00:00.000Z",
    cvFileName: "resume-1797747600542.pdf",
    cvUploadedAt: "2026-12-20T10:00:00.000Z",
  },
  experiences: [
    {
      title: "Barista",
      company: "Cafe Central",
      startDate: "2023-01-15T00:00:00.000Z",
      endDate: null,
      isCurrent: true,
    },
  ],
  skills: ["Espresso", "Cash handling"],
  education: [
    { school: "ROC van Amsterdam", degree: "MBO", field: "Hospitality", startYear: "2019", endYear: "2022" },
  ],
  jobsPosted: [
    {
      title: "Kitchen Assistant",
      location: "Amsterdam, Netherlands",
      pay: "€15 per hour",
      postedAt: "2026-12-01T08:00:00.000Z",
      statusText: "Active (job seekers can apply)",
      applicantsText: "2 active, 3 in total",
    },
  ],
  otherPosts: [
    { kindText: "Open to work post", title: "", text: "Looking for cafe work.", postedAt: "2026-12-10T08:00:00.000Z" },
  ],
  applicationsSent: [
    {
      jobTitle: "Barista",
      company: "Cafe Central",
      appliedAt: "2026-12-18T10:00:00.000Z",
      status: "shortlisted",
      coverNote: "I would love to join your team.",
    },
  ],
  applicationsReceived: [
    {
      jobTitle: "Kitchen Assistant",
      candidateName: "Lucas Meyer",
      appliedAt: "2026-12-19T10:00:00.000Z",
      status: "new",
    },
  ],
  invites: [
    {
      jobTitle: "Waiter",
      company: "Bistro Nine",
      invitedAt: "2026-12-19T12:00:00.000Z",
      status: "sent",
    },
  ],
  conversations: [
    {
      withName: "Cafe Central",
      messages: [
        { fromMe: false, text: "Hello Emma, thanks for applying.", at: "2026-12-18T11:00:00.000Z" },
        { fromMe: true, text: "Thank you, I am available this week.", at: "2026-12-18T11:05:00.000Z" },
      ],
    },
  ],
  notifications: [
    { text: "You are on the short list for Barista.", at: "2026-12-18T12:00:00.000Z" },
  ],
  files: [{ kind: "cv", label: "Your CV (PDF)", url: "https://example.com/signed-cv" }],
};

describe("buildReadableExportHtml", () => {
  it("renders every plain-English section with friendly dates", () => {
    const html = buildReadableExportHtml(baseInput);
    expect(html).toContain("Your Reelcruiter data");
    expect(html).toContain("Your profile");
    expect(html).toContain("Emma Johnson");
    expect(html).toContain("2 November 2026");
    expect(html).toContain("Jobs you posted");
    expect(html).toContain("€15 per hour");
    expect(html).toContain("Your applications");
    expect(html).toContain("Shortlisted: The employer liked your application.");
    expect(html).toContain("Applications you received");
    expect(html).toContain("Invites you received");
    expect(html).toContain("Waiting for your reply");
    expect(html).toContain("Your messages");
    expect(html).toContain("Conversation with Cafe Central");
    expect(html).toContain("Your notifications");
    expect(html).toContain("What we store and why");
    expect(html).toContain("support@reelcruiter.com");
    expect(html).toContain("Downloaded on 20 December 2026");
  });

  it("contains no raw IDs, enum values or storage paths", () => {
    const html = buildReadableExportHtml(baseInput);
    expect(html).not.toContain("shortlisted\"");
    expect(html).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
    expect(html).not.toContain("user_id");
    expect(html).not.toContain("post_id");
    expect(html).not.toContain("resume_url");
    expect(html).not.toContain("application_shortlisted");
  });

  it("escapes user text so markup in a bio cannot break the file", () => {
    const html = buildReadableExportHtml({
      ...baseInput,
      profile: { ...baseInput.profile, about: '<script>alert("x")</script> & more' },
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&amp; more");
  });

  it("uses plain-word empty states for a new account", () => {
    const html = buildReadableExportHtml({
      ...baseInput,
      jobsPosted: [],
      otherPosts: [],
      applicationsSent: [],
      applicationsReceived: [],
      invites: [],
      conversations: [],
      notifications: [],
      files: [],
    });
    expect(html).toContain("You have not posted any jobs yet.");
    expect(html).toContain("You have not applied to any jobs yet.");
    expect(html).toContain("No employer has invited you yet.");
    expect(html).toContain("You have no messages yet.");
    expect(html).toContain("You have no notifications yet.");
  });
});

describe("status and date helpers", () => {
  it("translates every application status into plain words", () => {
    expect(applicationStatusText("new").label).toBe("Applied");
    expect(applicationStatusText("viewed").label).toBe("Seen");
    expect(applicationStatusText("shortlisted").label).toBe("Shortlisted");
    expect(applicationStatusText("rejected").label).toBe("Not selected");
    expect(applicationStatusText("withdrawn").label).toBe("Withdrawn");
    expect(applicationStatusText(null).label).toBe("Applied");
  });

  it("translates invite statuses", () => {
    expect(inviteStatusText("sent")).toBe("Waiting for your reply");
    expect(inviteStatusText("applied")).toBe("You applied");
    expect(inviteStatusText("declined")).toBe("You declined");
  });

  it("formats dates in words and survives bad input", () => {
    expect(formatFriendlyDate("2026-12-20T12:00:00.000Z")).toBe("20 December 2026");
    expect(formatFriendlyDate(null)).toBe("");
    expect(formatFriendlyDate("not-a-date")).toBe("");
  });

  it("renders pay in words", () => {
    expect(readablePay({ pay_amount: 15, pay_currency: "EUR", pay_period: "hour" })).toBe("€15 per hour");
    expect(readablePay({ salary: "€14/hour" })).toBe("€14 per hour");
    expect(readablePay({})).toBe("");
  });
});

describe("assembleExportData with invites and notifications", () => {
  it("includes the new sections and defaults them when absent", () => {
    const withNew = assembleExportData({
      userId: "user-1",
      email: "me@example.com",
      profile: null,
      experiences: [],
      skills: [],
      education: [],
      applicationsSent: [],
      posts: [],
      applicationsReceived: [],
      invitesReceived: [{ id: "invite-1" }],
      conversations: [],
      messages: [],
      notifications: [{ id: "notif-1" }],
      files: [],
    });
    expect(withNew.invites_received).toHaveLength(1);
    expect(withNew.notifications).toHaveLength(1);

    const withoutNew = assembleExportData({
      userId: "user-1",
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
    expect(withoutNew.invites_received).toEqual([]);
    expect(withoutNew.notifications).toEqual([]);
  });
});
