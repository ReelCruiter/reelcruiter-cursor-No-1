import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  MODE_TOAST_DURATION_MS,
  afterDestinationSettles,
  countBadgeNotifications,
  modeSwitchToast,
  modeSwitchToastOptions,
  notificationVisibleInMode,
  parseModeParam,
  postLoginReturnPath,
  resolveModeSwitch,
  routeModeRequirement,
  shouldAutoSwitchForPendingInvite,
  shouldAutoSwitchToSeekerForJob,
} from "@/lib/modeSwitch";

describe("parseModeParam", () => {
  it("maps seeker and hiring, rejects everything else", () => {
    expect(parseModeParam("seeker")).toBe("job_seeker");
    expect(parseModeParam("hiring")).toBe("hiring");
    expect(parseModeParam("employer")).toBeNull();
    expect(parseModeParam("")).toBeNull();
    expect(parseModeParam(null)).toBeNull();
    expect(parseModeParam(undefined)).toBeNull();
  });
});

describe("resolveModeSwitch", () => {
  it("does nothing when the param matches the current mode", () => {
    expect(
      resolveModeSwitch({ param: "seeker", activeMode: "job_seeker", signedIn: true }),
    ).toEqual({ action: "none" });
    expect(
      resolveModeSwitch({ param: "hiring", activeMode: "hiring", signedIn: true }),
    ).toEqual({ action: "none" });
  });

  it("switches when the param differs from the current mode", () => {
    expect(
      resolveModeSwitch({ param: "seeker", activeMode: "hiring", signedIn: true }),
    ).toEqual({ action: "switch", targetMode: "job_seeker" });
    expect(
      resolveModeSwitch({ param: "hiring", activeMode: "job_seeker", signedIn: true }),
    ).toEqual({ action: "switch", targetMode: "hiring" });
  });

  it("defers while signed out so the param survives sign-in", () => {
    expect(
      resolveModeSwitch({ param: "seeker", activeMode: null, signedIn: false }),
    ).toEqual({ action: "defer" });
    expect(
      resolveModeSwitch({ param: "hiring", activeMode: "job_seeker", signedIn: false }),
    ).toEqual({ action: "defer" });
  });

  it("defers while the active mode is still loading", () => {
    expect(
      resolveModeSwitch({ param: "seeker", activeMode: null, signedIn: true }),
    ).toEqual({ action: "defer" });
  });

  it("ignores invalid params and treats a missing param as none", () => {
    expect(
      resolveModeSwitch({ param: "banana", activeMode: "hiring", signedIn: true }),
    ).toEqual({ action: "ignore" });
    expect(
      resolveModeSwitch({ param: null, activeMode: "hiring", signedIn: true }),
    ).toEqual({ action: "none" });
    expect(
      resolveModeSwitch({ param: "", activeMode: "hiring", signedIn: true }),
    ).toEqual({ action: "none" });
  });
});

describe("modeSwitchToast", () => {
  it("uses the one side pop-up wording for every case, dash-free", () => {
    expect(modeSwitchToast("job_seeker")).toBe("You're viewing as a job seeker");
    expect(modeSwitchToast("hiring")).toBe("You're viewing as an employer");
    expect(modeSwitchToast("hiring")).not.toContain("—");
    expect(modeSwitchToast("job_seeker")).not.toContain("—");
  });

  it("landing on the matching side shows the pop-up without switching", () => {
    const decision = resolveModeSwitch({
      param: "seeker",
      activeMode: "job_seeker",
      signedIn: true,
    });
    expect(decision).toEqual({ action: "none" });
    expect(modeSwitchToast("job_seeker")).toBe("You're viewing as a job seeker");
  });

  it("landing on the other side switches and shows the same pop-up", () => {
    const decision = resolveModeSwitch({
      param: "hiring",
      activeMode: "job_seeker",
      signedIn: true,
    });
    expect(decision).toEqual({ action: "switch", targetMode: "hiring" });
    if (decision.action === "switch") {
      expect(modeSwitchToast(decision.targetMode)).toBe("You're viewing as an employer");
    }
  });

  it("stays on screen for 3000ms so a cold landing cannot miss it", () => {
    expect(MODE_TOAST_DURATION_MS).toBe(3000);
    expect(modeSwitchToastOptions()).toEqual({ duration: 3000 });
  });
});

describe("afterDestinationSettles", () => {
  it("fires only after two animation frames, exactly once", () => {
    const frames: Array<() => void> = [];
    const raf = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        frames.push(() => cb(0));
        return frames.length;
      });
    const callback = vi.fn();

    afterDestinationSettles(callback);
    expect(callback).not.toHaveBeenCalled();

    // First frame: route committed, not yet painted.
    frames.shift()?.();
    expect(callback).not.toHaveBeenCalled();

    // Second frame: destination painted, callback fires once.
    frames.shift()?.();
    expect(callback).toHaveBeenCalledTimes(1);

    raf.mockRestore();
  });
});

describe("shouldAutoSwitchForPendingInvite", () => {
  it("switches an invited viewer out of hiring mode", () => {
    expect(
      shouldAutoSwitchForPendingInvite({
        hasPendingInvite: true,
        isOwnPost: false,
        activeMode: "hiring",
      }),
    ).toBe(true);
  });

  it("never switches the job owner", () => {
    expect(
      shouldAutoSwitchForPendingInvite({
        hasPendingInvite: true,
        isOwnPost: true,
        activeMode: "hiring",
      }),
    ).toBe(false);
  });

  it("does nothing without a pending invite or already in seeker mode", () => {
    expect(
      shouldAutoSwitchForPendingInvite({
        hasPendingInvite: false,
        isOwnPost: false,
        activeMode: "hiring",
      }),
    ).toBe(false);
    expect(
      shouldAutoSwitchForPendingInvite({
        hasPendingInvite: true,
        isOwnPost: false,
        activeMode: "job_seeker",
      }),
    ).toBe(false);
    expect(
      shouldAutoSwitchForPendingInvite({
        hasPendingInvite: true,
        isOwnPost: false,
        activeMode: null,
      }),
    ).toBe(false);
  });
});

describe("notificationVisibleInMode (mode-separated Alerts)", () => {
  it("hides hiring notifications in seeker mode and vice versa", () => {
    expect(notificationVisibleInMode({ role_context: "hiring" }, "job_seeker")).toBe(false);
    expect(notificationVisibleInMode({ role_context: "hiring" }, "hiring")).toBe(true);
    expect(notificationVisibleInMode({ role_context: "job_seeker" }, "hiring")).toBe(false);
    expect(notificationVisibleInMode({ role_context: "job_seeker" }, "job_seeker")).toBe(true);
  });

  it("shows neutral notifications on both sides", () => {
    expect(notificationVisibleInMode({ role_context: null }, "hiring")).toBe(true);
    expect(notificationVisibleInMode({ role_context: null }, "job_seeker")).toBe(true);
    expect(notificationVisibleInMode({}, "hiring")).toBe(true);
    expect(notificationVisibleInMode({ role_context: undefined }, "job_seeker")).toBe(true);
  });

  it("shows message notifications only on the recipient side", () => {
    // role_context is the recipient participant mode.
    expect(notificationVisibleInMode({ type: "message", role_context: "hiring" }, "hiring")).toBe(true);
    expect(notificationVisibleInMode({ type: "message", role_context: "hiring" }, "job_seeker")).toBe(false);
    expect(notificationVisibleInMode({ type: "message", role_context: "job_seeker" }, "job_seeker")).toBe(true);
    expect(notificationVisibleInMode({ type: "message", role_context: "job_seeker" }, "hiring")).toBe(false);
  });

  it("treats an unloaded mode as the job-seeker side", () => {
    expect(notificationVisibleInMode({ role_context: "job_seeker" }, null)).toBe(true);
    expect(notificationVisibleInMode({ role_context: "hiring" }, null)).toBe(false);
    expect(notificationVisibleInMode({ role_context: null }, null)).toBe(true);
  });
});

describe("countBadgeNotifications (badge scoped per mode)", () => {
  const rows = [
    { type: "application", read: false, seen: false, role_context: "hiring" },
    { type: "application", read: false, seen: false, role_context: "hiring" },
    { type: "invite", read: false, seen: false, role_context: "job_seeker" },
    { type: "follow", read: false, seen: false, role_context: null },
    { type: "message", read: false, seen: false, role_context: null },
    { type: "like", read: true, seen: false, role_context: null },
    { type: "comment", read: false, seen: true, role_context: null },
  ];

  it("counts only unseen notifications visible on the employer side", () => {
    expect(countBadgeNotifications(rows, "hiring")).toBe(3);
  });

  it("counts only unseen notifications visible on the job-seeker side", () => {
    expect(countBadgeNotifications(rows, "job_seeker")).toBe(2);
  });

  it("excludes messages, read items and seen items", () => {
    const onlyExcluded = [
      { type: "message", read: false, seen: false, role_context: "hiring" },
      { type: "application", read: true, seen: true, role_context: "hiring" },
      { type: "application", read: false, seen: true, role_context: "hiring" },
    ];
    expect(countBadgeNotifications(onlyExcluded, "hiring")).toBe(0);
  });

  it("counts unread rows when seen is missing (pre-migration fallback)", () => {
    const legacy = [{ type: "application", read: false, role_context: "hiring" }];
    expect(countBadgeNotifications(legacy, "hiring")).toBe(1);
    expect(countBadgeNotifications(legacy, "job_seeker")).toBe(0);
  });
});

describe("postLoginReturnPath", () => {
  it("keeps same-app paths including the mode parameter", () => {
    expect(postLoginReturnPath("/post/abc?mode=seeker")).toBe("/post/abc?mode=seeker");
    expect(postLoginReturnPath("/feed?segment=jobs&mode=seeker")).toBe(
      "/feed?segment=jobs&mode=seeker",
    );
    expect(postLoginReturnPath("/my-jobs?mode=hiring")).toBe("/my-jobs?mode=hiring");
  });

  it("rejects external, protocol-relative and auth paths", () => {
    expect(postLoginReturnPath("https://evil.example/post/1")).toBeNull();
    expect(postLoginReturnPath("//evil.example")).toBeNull();
    expect(postLoginReturnPath("/signin")).toBeNull();
    expect(postLoginReturnPath("/signin?from=/post/1")).toBeNull();
    expect(postLoginReturnPath("/signup")).toBeNull();
    expect(postLoginReturnPath("")).toBeNull();
    expect(postLoginReturnPath(null)).toBeNull();
    expect(postLoginReturnPath(42)).toBeNull();
  });
});

describe("mode switching wiring", () => {
  const layout = readFileSync("src/components/Layout.tsx", "utf8");
  const hook = readFileSync("src/lib/useModeDeepLink.ts", "utf8");
  const postDetail = readFileSync("src/pages/PostDetail.tsx", "utf8");
  const card = readFileSync("src/components/VideoPostCard.tsx", "utf8");
  const alerts = readFileSync("src/pages/Notifications.tsx", "utf8");
  const badge = readFileSync("src/lib/notificationsCount.ts", "utf8");
  const requireAuth = readFileSync("src/components/RequireAuth.tsx", "utf8");
  const signIn = readFileSync("src/pages/SignIn.tsx", "utf8");

  it("Layout applies mode deep links on every signed-in page", () => {
    expect(layout).toContain("useModeDeepLink()");
    expect(hook).toContain("resolveModeSwitch");
    expect(hook).toContain("runSwitch(decision.targetMode)");
    expect(hook).toContain("routeModeRequirement(location.pathname)");
    expect(hook).toContain("modeSwitchToast(targetMode)");
    expect(hook).toContain('next.delete("mode")');
    expect(hook).toContain("replace: true");
  });

  it("the job page auto-switches invited viewers and guards Apply", () => {
    expect(postDetail).toContain("shouldAutoSwitchToSeekerForJob");
    expect(postDetail).toContain("fetchViewerInviteForJob");
    expect(postDetail).toContain('if (activeMode === "hiring")');
    expect(postDetail).toContain("switchToSeekerSide");
    expect(card).toContain('if (activeMode === "hiring")');
    expect(card).toContain('switchMode("job_seeker")');
  });

  it("sign-in keeps the destination and its mode parameter", () => {
    expect(requireAuth).toContain("state={{ from:");
    expect(signIn).toContain("postLoginReturnPath");
    expect(signIn).toContain("window.location.replace(returnPath)");
    expect(postDetail).toContain("state: { from:");
  });

  it("Alerts shows and marks read only the current side", () => {
    expect(alerts).toContain("notificationVisibleInMode(n, activeMode)");
    expect(alerts).toContain("markVisibleRead");
    expect(alerts).toContain('.in("id", ids)');
    expect(alerts).not.toContain('.eq("recipient_id", uid)\n        .eq("read", false)');
  });

  it("the badge counts per side and recomputes on mode change", () => {
    expect(badge).toContain("countBadgeNotifications");
    expect(badge).toContain("onModeChange");
    expect(badge).toContain("fetchActiveMode");
  });

  it("in-app notification taps do not switch modes", () => {
    expect(alerts).not.toContain("switchMode");
    expect(alerts).not.toContain("modeSwitchToast");
  });

  it("every switch path uses the one side-change pop-up wording", () => {
    const modeSwitcher = readFileSync("src/components/ModeSwitcher.tsx", "utf8");
    // Manual Settings switch, deep links, push taps (via the
    // deep-link hook), pending-invite auto-switch and the
    // Apply guard all speak through modeSwitchToast.
    expect(modeSwitcher).toContain(
      "toast.success(modeSwitchToast(next), modeSwitchToastOptions())",
    );
    expect(hook).toContain(
      "toast.success(modeSwitchToast(targetMode), modeSwitchToastOptions())",
    );
    expect(postDetail).toContain(
      'toast.success(modeSwitchToast("job_seeker"), modeSwitchToastOptions())',
    );
    expect(card).toContain(
      'toast.success(modeSwitchToast("job_seeker"), modeSwitchToastOptions())',
    );
    // Link landings defer the pop-up until the destination
    // settles; direct actions keep immediate feedback.
    expect(hook).toContain("afterDestinationSettles");
    expect(postDetail).toContain("switchToSeekerSide(true)");
    for (const src of [modeSwitcher, hook, postDetail, card]) {
      expect(src).not.toContain("Now using");
      expect(src).not.toContain("Switched to");
    }
  });

  it("push links carry the side from role_context", () => {
    const push = readFileSync(
      "supabase/functions/process-notification-push/index.ts",
      "utf8",
    );
    expect(push).toContain("modeParamForRoleContext");
    expect(push).toContain("role_context");
    expect(push).toContain("withModeParam(url, modeParam)");
    expect(push).toContain('row.type === "invite"');
  });
});

describe("shouldAutoSwitchToSeekerForJob", () => {
  it("switches a hiring viewer with an invite relationship (any status)", () => {
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: true,
        hasActiveApplication: false,
        isOwnPost: false,
        activeMode: "hiring",
      }),
    ).toBe(true);
  });

  it("switches a hiring viewer with an active application", () => {
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: false,
        hasActiveApplication: true,
        isOwnPost: false,
        activeMode: "hiring",
      }),
    ).toBe(true);
  });

  it("never switches the job owner", () => {
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: true,
        hasActiveApplication: true,
        isOwnPost: true,
        activeMode: "hiring",
      }),
    ).toBe(false);
  });

  it("does not switch plain browsing with no relationship", () => {
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: false,
        hasActiveApplication: false,
        isOwnPost: false,
        activeMode: "hiring",
      }),
    ).toBe(false);
  });

  it("does not switch in seeker mode or while the mode is unknown", () => {
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: true,
        hasActiveApplication: true,
        isOwnPost: false,
        activeMode: "job_seeker",
      }),
    ).toBe(false);
    expect(
      shouldAutoSwitchToSeekerForJob({
        hasInviteRelationship: true,
        hasActiveApplication: true,
        isOwnPost: false,
        activeMode: null,
      }),
    ).toBe(false);
  });
});

describe("routeModeRequirement", () => {
  it("names the job-seeker side for /applications", () => {
    expect(routeModeRequirement("/applications")).toBe("job_seeker");
  });

  it("names the employer side for /my-jobs and its children", () => {
    expect(routeModeRequirement("/my-jobs")).toBe("hiring");
    expect(routeModeRequirement("/my-jobs/abc/applications")).toBe("hiring");
  });

  it("leaves shared routes alone", () => {
    expect(routeModeRequirement("/feed")).toBeNull();
    expect(routeModeRequirement("/post/abc")).toBeNull();
    expect(routeModeRequirement("/messages")).toBeNull();
    expect(routeModeRequirement("/notifications")).toBeNull();
    expect(routeModeRequirement("/my-jobs-archive")).toBeNull();
  });
});
