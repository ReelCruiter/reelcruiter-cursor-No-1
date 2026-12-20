import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Responsive layout contracts from the 2026-12-20 tablet and
 * desktop audit. Each assertion pins a defect fix so a later
 * edit cannot silently reintroduce it. Mobile rendering is
 * unchanged by every fix here: classes are breakpoint-scoped
 * (sm/md/lg) unless the defect also existed on mobile.
 */
describe("candidate profile header (desktop name collapse)", () => {
  const page = readFileSync("src/pages/UserProfile.tsx", "utf8");

  it("gives the identity block a minimum width from sm up", () => {
    expect(page).toContain("sm:min-w-[260px]");
  });

  it("lets the action buttons wrap below instead of crushing the name", () => {
    expect(page).toContain("sm:flex-wrap");
    expect(page).toContain("sm:min-w-0");
  });

  it("widens the profile column on desktop", () => {
    expect(page).toContain("max-w-2xl lg:max-w-3xl");
  });
});

describe("video loading box (layout shift)", () => {
  it("SecureVideo loading state reserves the caller's aspect box", () => {
    const source = readFileSync("src/components/SecureVideo.tsx", "utf8");
    expect(source).toContain('aria-label="Loading video"');
    expect(source).toContain(
      'bg-black flex items-center justify-center ${className ?? "w-full h-full"}',
    );
    expect(source).not.toContain(
      'className="w-full h-full bg-black flex items-center justify-center"',
    );
  });
});

describe("feed sticky bar and column alignment", () => {
  const feed = readFileSync("src/pages/Feed.tsx", "utf8");

  it("sticky tab bar is opaque so video colours cannot bleed through", () => {
    expect(feed).toContain("py-1.5 bg-background mb-2");
    expect(feed).not.toContain("bg-background/95");
    expect(feed).not.toContain("supports-[backdrop-filter]:bg-background/80");
  });

  it("tabs, filters and count share the 640px card column edge from sm up", () => {
    expect(feed).toContain("sm:max-w-[640px] sm:mx-auto");
    expect(feed).toContain(
      "hidden sm:flex items-center justify-end gap-2 mb-5 sm:max-w-[640px] sm:mx-auto",
    );
  });

  it("segment switches reset scroll to the top of the new list", () => {
    expect(feed).toContain("if (next !== segment) window.scrollTo(0, 0);");
  });

  it("candidates directory widens on tablet and desktop", () => {
    expect(feed).toContain(
      "max-w-[640px] md:max-w-3xl lg:max-w-[880px] mx-auto",
    );
  });
});

describe("edit profile drawer (sticky header and footer)", () => {
  const sheet = readFileSync("src/components/EditProfileSheet.tsx", "utf8");

  it("only the form scrolls from sm up, keeping Save and Close visible", () => {
    expect(sheet).toContain("sm:overflow-hidden sm:flex sm:flex-col");
    expect(sheet).toContain("sm:flex-1 sm:min-h-0 sm:overflow-y-auto");
    expect(sheet).toContain("sm:shrink-0 sm:pb-4");
    expect(sheet).toContain("sm:shrink-0 sm:pt-4");
  });

  it("mobile keeps the single whole-sheet scroll", () => {
    expect(sheet).toContain("overflow-y-auto sm:overflow-hidden");
  });
});

describe("messages panes", () => {
  const page = readFileSync("src/pages/Messages.tsx", "utf8");
  const css = readFileSync("src/index.css", "utf8");

  it("list pane widens on desktop", () => {
    expect(page).toContain("sm:w-[340px] lg:w-[400px]");
  });

  it("names clamp to two lines from sm up and truncate on mobile", () => {
    expect(page).toContain("conversation-name");
    expect(css).toContain(".conversation-name");
    expect(css).toContain("-webkit-line-clamp: 2");
    expect(css).toContain("text-overflow: ellipsis");
  });

  it("scroll containers cannot overflow horizontally", () => {
    expect(page).toContain("overflow-y-auto overflow-x-hidden pb-3");
    expect(page).toContain("overflow-y-auto overflow-x-hidden px-3");
  });

  it("empty thread fits without a phantom scrollbar", () => {
    // The scroll container is a flex column and the empty state
    // centres with auto margins. A min-h-full empty state plus the
    // space-y-4 margin on the scroll-anchor div overflowed the
    // container by 16px, showing a phantom scrollbar on desktop.
    expect(page).toContain(
      "flex flex-col flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3",
    );
    expect(page).toContain(
      "my-auto flex flex-col items-center text-center py-6",
    );
    expect(page).not.toContain("min-h-full flex flex-col items-center");
  });
});

describe("empty states and pointer-neutral copy", () => {
  it("post and user not-found states centre vertically", () => {
    const post = readFileSync("src/pages/PostDetail.tsx", "utf8");
    expect(post).toContain(
      "min-h-[60dvh] flex flex-col items-center justify-center text-center",
    );
    const user = readFileSync("src/pages/UserProfile.tsx", "utf8");
    expect(user).toContain(
      "min-h-[60dvh] flex flex-col items-center justify-center text-center",
    );
  });

  it("alerts copy does not tell desktop users to tap", () => {
    const page = readFileSync("src/pages/Notifications.tsx", "utf8");
    expect(page).not.toContain("Tap to");
    expect(page).toContain("View the job and apply.");
  });
});

describe("legal pages and landing captions", () => {
  it("legal header shares the body column and headings clear the sticky header", () => {
    const layout = readFileSync("src/components/LegalLayout.tsx", "utf8");
    expect(layout).toContain(
      "container max-w-3xl flex items-center justify-between h-16",
    );
    expect(layout).toContain("[&_h2]:scroll-mt-24");
  });

  it("landing demo captions balance their lines from sm up", () => {
    const landing = readFileSync("src/pages/Landing.tsx", "utf8");
    expect(landing).toContain("sm:text-balance");
  });
});
