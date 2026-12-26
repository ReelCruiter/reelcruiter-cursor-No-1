import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EMAILABLE_NOTIFICATION_TYPES,
  MESSAGE_EMAIL_DELAY_MS,
  emailFooter,
  isEmailableNotificationType,
  listUnsubscribeHeader,
  messageEmailDecision,
  notificationEmailCopy,
  outboxRowDecision,
  resolveActorDisplayName,
  resolveFromAddress,
  welcomeEmailCopy,
  withModeParam,
} from "./notificationEmailCopy";

const SITE = "https://reelcruiter.com";

const base = {
  actorName: "TEST QA Bistro",
  actorId: "actor-1",
  jobTitle: "Barista",
  postId: "post-1",
  preview: null,
  siteUrl: SITE,
};

describe("emailable types", () => {
  // Email policy (Muhammad, 2026-12-20): email only for a job
  // invite, a new application and an unread message. Everything
  // else stays in-app and push only.
  it("covers exactly invite, application and message", () => {
    expect([...EMAILABLE_NOTIFICATION_TYPES].sort()).toEqual(
      ["application", "invite", "message"].sort(),
    );
  });

  it("excludes shortlisted, rejected, follow, like and comment", () => {
    expect(isEmailableNotificationType("application_shortlisted")).toBe(false);
    expect(isEmailableNotificationType("application_rejected")).toBe(false);
    expect(isEmailableNotificationType("follow")).toBe(false);
    expect(isEmailableNotificationType("like")).toBe(false);
    expect(isEmailableNotificationType("comment")).toBe(false);
  });

  it("excludes application_withdrawn: withdrawals are in-app and push only", () => {
    expect(isEmailableNotificationType("application_withdrawn")).toBe(false);
    expect([...EMAILABLE_NOTIFICATION_TYPES]).not.toContain("application_withdrawn");
    const edge = readFileSync(
      "supabase/functions/process-notification-email/index.ts",
      "utf8",
    );
    expect(edge).not.toContain("application_withdrawn");
  });

  it("in-app only types produce no email copy", () => {
    for (const type of [
      "application_shortlisted",
      "application_rejected",
      "follow",
      "like",
      "comment",
      "application_withdrawn",
    ]) {
      expect(notificationEmailCopy(type, base)).toBeNull();
    }
  });
});

describe("invite email", () => {
  it("uses the approved subject and body with a job link", () => {
    const copy = notificationEmailCopy("invite", {
      ...base,
      inviterPersonName: "Abbas",
      inviterCompanyName: "reelcruiter.com",
    });
    // Subject and body name the person and their company
    // (Muhammad, 2026-12-20).
    expect(copy?.subject).toBe("Abbas from reelcruiter.com invited you to apply on Reelcruiter");
    expect(copy?.body).toContain(
      "Abbas from reelcruiter.com invited you to apply for Barista on Reelcruiter. They saw your profile and would like you to apply. Your phone number and email address stay private until you choose to apply. If you apply, they can see them on your full CV.",
    );
    expect(copy?.body).toContain(`View the job: ${SITE}/post/post-1?mode=seeker`);
  });

  it("falls back to company alone, person alone, then generic", () => {
    const companyOnly = notificationEmailCopy("invite", {
      ...base,
      inviterCompanyName: "TEST QA Bistro",
    });
    expect(companyOnly?.subject).toBe("TEST QA Bistro invited you to apply on Reelcruiter");
    const personOnly = notificationEmailCopy("invite", {
      ...base,
      actorName: "Someone",
      inviterPersonName: "Abbas",
    });
    expect(personOnly?.subject).toBe("Abbas invited you to apply on Reelcruiter");
    const generic = notificationEmailCopy("invite", { ...base, actorName: "Someone" });
    expect(generic?.subject).toBe("You were invited to apply on Reelcruiter");
    expect(generic?.body).toContain(
      "You were invited to apply for Barista on Reelcruiter.",
    );
  });

  it("falls back gracefully without a job title or post", () => {
    const copy = notificationEmailCopy("invite", { ...base, jobTitle: null, postId: null });
    expect(copy?.body).toContain("invited you to apply for a job on Reelcruiter");
    expect(copy?.body).toContain(`Browse jobs: ${SITE}/feed?segment=jobs&mode=seeker`);
  });

  it("is emailable and dash-free", () => {
    expect(isEmailableNotificationType("invite")).toBe(true);
    const copy = notificationEmailCopy("invite", base);
    expect(copy?.subject).not.toMatch(/[—–]/);
    expect(copy?.body).not.toMatch(/[—–]/);
  });
});

describe("existing emails keep working", () => {
  it("message email keeps subject, preview and inbox link", () => {
    const copy = notificationEmailCopy("message", { ...base, preview: "Hello there" });
    expect(copy?.subject).toBe("TEST QA Bistro sent you a message on Reelcruiter");
    expect(copy?.body).toContain('Preview: "Hello there"');
    expect(copy?.body).toContain(`Open your inbox: ${SITE}/messages`);
  });

  it("application email keeps subject and review link", () => {
    const copy = notificationEmailCopy("application", base);
    expect(copy?.subject).toBe("TEST QA Bistro applied to your job on Reelcruiter");
    expect(copy?.body).toContain("applied to your job: Barista");
    expect(copy?.body).toContain(`Review applications: ${SITE}/my-jobs?mode=hiring`);
  });

  it("non-emailable types return null", () => {
    expect(notificationEmailCopy("like", base)).toBeNull();
    expect(notificationEmailCopy("comment", base)).toBeNull();
    expect(notificationEmailCopy("follow", base)).toBeNull();
  });
});

describe("unsubscribe", () => {
  it("every email ends with the settings footer", () => {
    for (const type of EMAILABLE_NOTIFICATION_TYPES) {
      const copy = notificationEmailCopy(type, base);
      expect(copy?.body.endsWith(emailFooter(SITE))).toBe(true);
    }
    expect(emailFooter(SITE)).toBe(
      `You are getting this because email notifications are on. Turn them off anytime in Settings: ${SITE}/settings`,
    );
  });

  it("List-Unsubscribe header points at Settings and a mailto", () => {
    expect(listUnsubscribeHeader(SITE)).toBe(
      `<${SITE}/settings>, <mailto:notifications@reelcruiter.com?subject=unsubscribe>`,
    );
  });
});

describe("15-minute message delay", () => {
  const created = "2026-12-19T20:00:00.000Z";

  it("delay is 15 minutes", () => {
    expect(MESSAGE_EMAIL_DELAY_MS).toBe(15 * 60 * 1000);
  });

  it("not due before 15 minutes even when unread", () => {
    expect(
      messageEmailDecision({
        notificationCreatedAt: created,
        now: new Date("2026-12-19T20:14:59.000Z"),
        hasUnreadMessage: true,
      }),
    ).toBe("not_due");
  });

  it("due and unread sends", () => {
    expect(
      messageEmailDecision({
        notificationCreatedAt: created,
        now: new Date("2026-12-19T20:15:00.000Z"),
        hasUnreadMessage: true,
      }),
    ).toBe("send");
  });

  it("due but read skips", () => {
    expect(
      messageEmailDecision({
        notificationCreatedAt: created,
        now: new Date("2026-12-19T21:00:00.000Z"),
        hasUnreadMessage: false,
      }),
    ).toBe("already_read");
  });
});

describe("actor display name", () => {
  it("hiring actor with a company uses the company name", () => {
    expect(
      resolveActorDisplayName({
        fullName: "Abbas",
        companyName: "Cafe Central",
        isHiring: true,
      }),
    ).toBe("Cafe Central");
  });

  it("hiring actor without a company uses their own name, never Someone", () => {
    // Live proof 2026-12-20: emp2 has a full name but no
    // company name, and the shortlisted email said "Someone".
    expect(
      resolveActorDisplayName({
        fullName: "TEST QA Employer2 - Please Delete",
        companyName: "",
        isHiring: true,
      }),
    ).toBe("TEST QA Employer2 - Please Delete");
    expect(
      resolveActorDisplayName({ fullName: "Abbas", companyName: null, isHiring: true }),
    ).toBe("Abbas");
  });

  it("hiring actor with neither name falls back to Someone", () => {
    expect(
      resolveActorDisplayName({ fullName: "  ", companyName: null, isHiring: true }),
    ).toBe("Someone");
    expect(resolveActorDisplayName({ isHiring: true })).toBe("Someone");
  });

  it("seeker actor uses their full name", () => {
    expect(
      resolveActorDisplayName({
        fullName: "Emma Johnson",
        companyName: "Ignored Co",
        isHiring: false,
      }),
    ).toBe("Emma Johnson");
    expect(resolveActorDisplayName({ fullName: null, isHiring: false })).toBe("Someone");
  });

  it("email subjects use the resolved name end to end, never Someone", () => {
    const actorName = resolveActorDisplayName({
      fullName: "Emma Johnson",
      companyName: "",
      isHiring: false,
    });
    const copy = notificationEmailCopy("application", { ...base, actorName });
    expect(copy?.subject).toBe("Emma Johnson applied to your job on Reelcruiter");
    expect(copy?.subject).not.toContain("Someone");
  });
});

describe("from address", () => {
  it("uses the configured sender when set", () => {
    expect(resolveFromAddress("Reelcruiter <notifications@reelcruiter.com>")).toBe(
      "Reelcruiter <notifications@reelcruiter.com>",
    );
  });

  it("defaults to the verified domain, never the Resend sandbox", () => {
    expect(resolveFromAddress(undefined)).toBe("Reelcruiter <notifications@reelcruiter.com>");
    expect(resolveFromAddress("  ")).toBe("Reelcruiter <notifications@reelcruiter.com>");
    expect(resolveFromAddress(undefined)).not.toContain("onboarding@resend.dev");
  });
});

describe("copy hygiene", () => {
  it("no em-dashes or en-dashes in any email copy", () => {
    for (const type of EMAILABLE_NOTIFICATION_TYPES) {
      const copy = notificationEmailCopy(type, { ...base, preview: "Hi" });
      expect(copy?.subject).not.toMatch(/[—–]/);
      expect(copy?.body).not.toMatch(/[—–]/);
      expect(copy?.html).not.toMatch(/[—–]/);
    }
  });
});

describe("branded html", () => {
  it("every emailable type has html with the real logo mark and wordmark", () => {
    for (const type of EMAILABLE_NOTIFICATION_TYPES) {
      const copy = notificationEmailCopy(type, base);
      expect(copy?.html).toBeTruthy();
      expect(copy?.html).toContain(`src="${SITE}/reelcruiter-logo.png"`);
      expect(copy?.html).toContain('alt="Reelcruiter"');
      expect(copy?.html).toContain("#1A2744");
      expect(copy?.html).toContain("Cruiter");
    }
  });

  it("invite html has the button, privacy note and no visible raw job link", () => {
    const copy = notificationEmailCopy("invite", {
      ...base,
      inviterPersonName: "Abbas",
      inviterCompanyName: "reelcruiter.com",
    });
    expect(copy?.html).toContain("Abbas from reelcruiter.com invited you to apply");
    expect(copy?.html).toContain("View job and apply");
    expect(copy?.html).toContain(`href="${SITE}/post/post-1?mode=seeker"`);
    expect(copy?.html).not.toContain(`>${SITE}/post/post-1<`);
    expect(copy?.html).toContain(
      "Your phone number and email address stay private until you choose to apply.",
    );
    expect(copy?.html).toContain(
      "Not interested? You can ignore this invite. Nothing is shared with the employer unless you apply.",
    );
  });

  it("footer links to settings with tidy link text", () => {
    const copy = notificationEmailCopy("invite", base);
    expect(copy?.html).toContain("Manage email settings");
    expect(copy?.html).toContain(`href="${SITE}/settings"`);
    expect(copy?.html).toContain(
      "You are receiving this because email notifications are on.",
    );
  });

  it("greets the recipient by first name when known", () => {
    const copy = notificationEmailCopy("invite", { ...base, recipientName: "Muhammad Abbas" });
    expect(copy?.html).toContain("Hi Muhammad,");
    const anonymous = notificationEmailCopy("invite", base);
    expect(anonymous?.html).not.toContain("Hi ,");
  });

  it("escapes actor names and previews in html", () => {
    const copy = notificationEmailCopy("message", {
      ...base,
      actorName: '<script>alert("x")</script>',
      preview: 'He said "hi" <b>now</b>',
    });
    expect(copy?.html).not.toContain("<script>");
    expect(copy?.html).toContain("&lt;script&gt;");
    expect(copy?.html).toContain("&quot;x&quot;");
    expect(copy?.html).toContain("&lt;b&gt;now&lt;/b&gt;");
  });

  it("job card shows location, type and pay when provided", () => {
    const copy = notificationEmailCopy("invite", {
      ...base,
      jobLocation: "Amsterdam, Netherlands",
      jobType: "Part time",
      payLabel: "€15 per hour",
    });
    expect(copy?.html).toContain("Barista");
    expect(copy?.html).toContain("Amsterdam, Netherlands · Part time · €15 per hour");
  });

  it("job card omits the meta line and the card cleanly when details are absent", () => {
    const noMeta = notificationEmailCopy("invite", base);
    expect(noMeta?.html).toContain("Barista");
    expect(noMeta?.html).not.toContain("Amsterdam");
    const noJob = notificationEmailCopy("invite", { ...base, jobTitle: null, postId: null });
    expect(noJob?.html).not.toContain("#F8FAFC");
    expect(noJob?.html).toContain(`href="${SITE}/feed?segment=jobs&amp;mode=seeker"`);
  });

  it("each type has its own call to action", () => {
    expect(notificationEmailCopy("message", base)?.html).toContain("Open your inbox");
    expect(notificationEmailCopy("application", base)?.html).toContain("Review applications");
    expect(notificationEmailCopy("invite", base)?.html).toContain("View job and apply");
  });
});

describe("live outbox row decisions", () => {
  const now = new Date("2026-12-19T21:00:00.000Z");

  it("unsent, never failed, due rows process", () => {
    expect(
      outboxRowDecision(
        { sent_at: null, last_error: null, not_before: "2026-12-19T20:00:00.000Z" },
        now,
      ),
    ).toBe("process");
  });

  it("sent rows are already sent", () => {
    expect(
      outboxRowDecision(
        { sent_at: "2026-12-19T20:30:00.000Z", last_error: null, not_before: null },
        now,
      ),
    ).toBe("already_sent");
  });

  it("failed rows are closed forever, never retried", () => {
    expect(
      outboxRowDecision(
        { sent_at: null, last_error: "validation_error", not_before: null },
        now,
      ),
    ).toBe("previously_failed");
  });

  it("rows before their not_before time are not due", () => {
    expect(
      outboxRowDecision(
        { sent_at: null, last_error: null, not_before: "2026-12-19T21:15:00.000Z" },
        now,
      ),
    ).toBe("not_due");
  });
});

describe("edge function and migration mirror this module", () => {
  const fn = readFileSync("supabase/functions/process-notification-email/index.ts", "utf8");
  const migration = readFileSync(
    "supabase/migrations/20261219220000_phase5_outbox_fix.sql",
    "utf8",
  );
  const superseded = readFileSync(
    "supabase/migrations/20261219210000_phase5_emails.sql",
    "utf8",
  );

  it("edge function handles exactly the three emailable types and the drain mode", () => {
    for (const type of EMAILABLE_NOTIFICATION_TYPES) {
      expect(fn).toContain(`"${type}"`);
    }
    expect(fn).toContain('const EMAILABLE_TYPES = ["message", "application", "invite"];');
    expect(fn).not.toContain('"application_shortlisted"');
    expect(fn).not.toContain('"application_rejected"');
    expect(fn).not.toContain('case "follow"');
    expect(fn).toContain("process_due");
    expect(fn).toContain("not_before");
  });

  it("edge function dispatch is service-caller only, welcome stays user-auth", () => {
    expect(fn).toContain("function isServiceCaller(req: Request)");
    expect(fn).toContain('"x-cron-secret"');
    expect(fn).toContain('req.headers.get("apikey")');
    expect(fn).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(fn).toContain('error: "Unauthorized"');
    // Welcome (user-auth, sends to caller only) is handled before the gate.
    expect(fn.indexOf("body.welcome === true")).toBeLessThan(
      fn.indexOf("if (!isServiceCaller(req))"),
    );
    expect(fn.indexOf("if (!isServiceCaller(req))")).toBeLessThan(
      fn.indexOf("body.process_due === true"),
    );
  });

  it("edge function closes rows whose type is no longer emailable", () => {
    expect(fn).toContain('await markDone(admin, notificationId, "type not emailable");');
  });

  it("edge function claims each outbox row atomically before sending", () => {
    // One invite once produced two emails: overlapping drains both
    // passed the unsent read. The claim update sets sent_at only
    // while it is still NULL, so exactly one run may send.
    expect(fn).toContain(".update({ sent_at: new Date().toISOString() })");
    expect(fn).toContain('.is("sent_at", null)');
    expect(fn).toContain('reason: "claimed by another run"');
    expect(fn.indexOf("claimed by another run")).toBeLessThan(
      fn.indexOf("api.resend.com"),
    );
  });

  it("edge function sends the unsubscribe header and footer, no sandbox sender", () => {
    expect(fn).toContain("List-Unsubscribe");
    expect(fn).toContain("Turn them off anytime in Settings");
    expect(fn).not.toContain("onboarding@resend.dev");
    expect(fn).toContain("notifications@reelcruiter.com");
  });

  it("edge function checks message read state before sending", () => {
    expect(fn).toContain("already read");
    expect(fn).toContain('.eq("read", false)');
  });

  it("edge function invite subject names the person and their company", () => {
    expect(fn).toContain("function inviterLabel(");
    expect(fn).toContain("from ${company}");
    expect(fn).toContain("invited you to apply on Reelcruiter");
    expect(fn).not.toContain("You have been invited to apply on Reelcruiter");
  });

  it("edge function resolves actor names with the company then person fallback", () => {
    expect(fn).toContain("function resolveActorDisplayName(");
    expect(fn).toContain("companyName || fullName || \"Someone\"");
    expect(fn).toContain("const actorName = resolveActorDisplayName({");
    expect(fn).not.toContain("actorHiring ? actorProfile?.company_name");
  });

  it("edge function sends the branded html part with the real logo", () => {
    expect(fn).toContain("html: copy.html");
    expect(fn).toContain("View job and apply");
    expect(fn).toContain("Manage email settings");
    expect(fn).toContain("reelcruiter-logo.png");
    expect(fn).toContain('alt="Reelcruiter"');
    expect(fn).toContain(
      "Your phone number and email address stay private until you choose to apply.",
    );
  });

  it("edge function builds the job card details from the post", () => {
    expect(fn).toContain("formatPayLabel");
    expect(fn).toContain("pay_amount_max");
    expect(fn).toContain("pay_currency");
    expect(fn).toContain("per hour");
  });

  it("no edge function falls back to the Resend sandbox sender", () => {
    for (const name of ["notify-safety-event", "submit-contact", "submit-support"]) {
      const src = readFileSync(`supabase/functions/${name}/index.ts`, "utf8");
      expect(src).not.toContain("onboarding@resend.dev");
      expect(src).toContain("notifications@reelcruiter.com");
    }
  });

  it("support email is branded HTML with a View attachment button, no raw signed URL in text", () => {
    const src = readFileSync("supabase/functions/submit-support/index.ts", "utf8");
    expect(src).toContain("View attachment:");
    expect(src).toContain("reelcruiter-logo.png");
    expect(src).toContain("New support message:");
    expect(src).toContain("html,");
    // Plain fallback must not paste the long signed URL as a line.
    expect(src).not.toContain("${data.signedUrl}");
    expect(src).not.toContain("attachmentLines");
  });

  it("historical Phase 5 migration queued decision emails and scheduled the drain", () => {
    expect(migration).toContain("application_shortlisted");
    expect(migration).toContain("application_rejected");
    expect(migration).toContain("not_before");
    expect(migration).toContain("15 minutes");
    expect(migration).toContain("process-notification-emails");
    expect(migration).toContain("process_due");
  });

  it("function and migration use only live outbox columns", () => {
    // Live schema: notification_id, created_at, sent_at, last_error,
    // not_before. No status, attempts or claim columns exist.
    for (const src of [fn, migration]) {
      expect(src).not.toMatch(/\.eq\("status"/);
      expect(src).not.toMatch(/\bstatus\s*=/);
      expect(src).not.toContain("attempts");
      expect(src).not.toContain("claimed_at");
    }
    expect(fn).toContain('.is("last_error", null)');
    expect(fn).toContain("previously failed");
    expect(migration).toContain("sent_at IS NULL AND last_error IS NULL");
    expect(migration).toContain("ADD COLUMN IF NOT EXISTS not_before");
  });

  it("email policy migration queues only invite, application and message", () => {
    const policy = readFileSync(
      "supabase/migrations/20261220190000_email_policy.sql",
      "utf8",
    );
    expect(policy).toContain("queue_notification_email");
    expect(policy).toContain("'message'");
    expect(policy).toContain("'application'");
    expect(policy).toContain("'invite'");
    expect(policy).not.toContain("'follow'");
    expect(policy).not.toContain("'application_shortlisted'");
    expect(policy).not.toContain("'application_rejected'");
    expect(policy).toContain("15 minutes");
    expect(policy).toContain("ON CONFLICT (notification_id) DO NOTHING");
    // The queue list itself, between NOT IN ( and the closing paren.
    const list = policy.slice(policy.indexOf("NOT IN ("), policy.indexOf(") THEN"));
    expect(list).toContain("'message'");
    expect(list).toContain("'application'");
    expect(list).toContain("'invite'");
    expect(list).not.toContain("follow");
    expect(list).not.toContain("shortlisted");
    expect(list).not.toContain("rejected");
  });

  it("invite migration queues invite emails with the exact enum label", () => {
    const inviteMigration = readFileSync(
      "supabase/migrations/20261220140000_job_invites.sql",
      "utf8",
    );
    expect(inviteMigration).toContain("'invite'");
    expect(inviteMigration).toContain("queue_notification_email");
    expect(inviteMigration).toContain("not_before");
    const enumMigration = readFileSync(
      "supabase/migrations/20261220130000_invite_notification_type.sql",
      "utf8",
    );
    expect(enumMigration).toContain("ADD VALUE IF NOT EXISTS 'invite'");
    expect(enumMigration).not.toContain("CREATE TABLE");
  });

  it("the failed first migration is comment-only and superseded", () => {
    expect(superseded).toContain("SUPERSEDED");
    expect(superseded).not.toContain("ALTER TABLE");
    expect(superseded).not.toContain("CREATE OR REPLACE FUNCTION");
    expect(superseded).not.toContain("cron.schedule");
  });
});

describe("email deep-link mode parameters", () => {
  it("withModeParam appends with ? or & as needed", () => {
    expect(withModeParam("https://reelcruiter.com/post/1", "seeker")).toBe(
      "https://reelcruiter.com/post/1?mode=seeker",
    );
    expect(withModeParam("https://reelcruiter.com/feed?segment=jobs", "seeker")).toBe(
      "https://reelcruiter.com/feed?segment=jobs&mode=seeker",
    );
    expect(withModeParam("https://reelcruiter.com/my-jobs", "hiring")).toBe(
      "https://reelcruiter.com/my-jobs?mode=hiring",
    );
  });

  it("candidate-facing emails open the job-seeker side", () => {
    for (const type of ["invite"]) {
      const copy = notificationEmailCopy(type, base);
      expect(copy?.body).toContain("mode=seeker");
      expect(copy?.html).toContain("mode=seeker");
      expect(copy?.body).not.toContain("mode=hiring");
    }
  });

  it("new-application emails open the employer side", () => {
    const copy = notificationEmailCopy("application", base);
    expect(copy?.body).toContain(`${SITE}/my-jobs?mode=hiring`);
    expect(copy?.html).toContain(`href="${SITE}/my-jobs?mode=hiring"`);
  });

  it("message emails carry no mode parameter", () => {
    const copy = notificationEmailCopy("message", { ...base, preview: "Hello" });
    expect(copy?.body).toContain(`${SITE}/messages`);
    expect(copy?.body).not.toContain("mode=");
    expect(copy?.html).not.toContain("mode=");
  });

  it("the edge function mirrors the mode parameters", () => {
    const fn = readFileSync(
      "supabase/functions/process-notification-email/index.ts",
      "utf8",
    );
    expect(fn).toContain("function withModeParam");
    expect(fn).toContain('withModeParam(`${SITE_URL}/post/${postId}`, "seeker")');
    expect(fn).toContain('withModeParam(`${SITE_URL}/my-jobs`, "hiring")');
    expect(fn).toContain("seekerJobUrl ?? seekerJobsUrl");
    expect(fn).toContain("hiringJobsUrl");
  });
});


describe("welcome email (approved 2026-12-26)", () => {
  it("job seeker welcome uses exact official subject, body and button", () => {
    const copy = welcomeEmailCopy("job_seeker", "Emma Test", SITE);
    expect(copy.subject).toBe("Your profile is half done. Add your video.");
    expect(copy.body).toContain("Hi Emma,");
    expect(copy.body).toContain("Show employers who you are, even before the first interview.");
    expect(copy.body).toContain("Upload your CV and we build half your profile for you.");
    expect(copy.html).toContain("Finish my profile");
    expect(copy.html).toContain("reelcruiter-logo.png");
    expect(copy.body).not.toContain("Muhammad Abbas");
  });

  it("employer welcome uses exact official subject, body and button", () => {
    const copy = welcomeEmailCopy("employer", "Reelcruiter", SITE);
    expect(copy.subject).toBe("See candidates before you interview them");
    expect(copy.body).toContain("See who candidates really are before the interview.");
    expect(copy.body).toContain("Post your job, watch short candidate videos");
    expect(copy.html).toContain("Post a job");
    expect(copy.body).not.toContain("Muhammad Abbas");
  });

  it("edge function mirrors welcome copy with an atomic once-only claim", () => {
    const fn = readFileSync("supabase/functions/process-notification-email/index.ts", "utf8");
    expect(fn).toContain("Your profile is half done. Add your video.");
    expect(fn).toContain("See candidates before you interview them");
    expect(fn).toContain("welcome_email_sent_at");
    expect(fn).toContain('.is("welcome_email_sent_at", null)');
    expect(fn).toContain("body.welcome === true");
    expect(fn).toContain("account predates welcome email");
    const migration = readFileSync(
      "supabase/migrations/20261226060000_welcome_email.sql",
      "utf8",
    );
    expect(migration).toContain("welcome_email_sent_at");
  });
});

describe("support auto-reply", () => {
  it("both support routes send a branded confirmation with reference and 48 hours", () => {
    for (const name of ["submit-support", "submit-contact"]) {
      const src = readFileSync(`supabase/functions/${name}/index.ts`, "utf8");
      expect(src).toContain("We received your message");
      expect(src).toContain("within 48 hours");
      expect(src).toContain("Your reference:");
      expect(src).toContain("emergency services");
      expect(src).toContain("replyWithinHours: 48");
      expect(src).toContain("reelcruiter-logo.png");
    }
    const settings = readFileSync("src/pages/Settings.tsx", "utf8");
    expect(settings).toContain("within 48 hours");
    const contact = readFileSync("src/pages/legal/Contact.tsx", "utf8");
    expect(contact).toContain("Message received. Thank you.");
  });
});
