import { describe, expect, it } from "vitest";
import {
  TabBackMachine,
  isBackToFeedTabRoot,
  isRemnantPath,
  isTabRootPath,
  isTabRootSentinel,
  shouldGoFeedOnPop,
  type TabBackAction,
} from "./tabBack";

describe("tab root paths", () => {
  it("covers the four tab destinations", () => {
    for (const path of ["/feed", "/upload", "/messages", "/notifications"]) {
      expect(isTabRootPath(path)).toBe(true);
    }
  });

  it("excludes Profile, detail and utility pages", () => {
    for (const path of ["/profile", "/post/123", "/user/abc", "/settings", "/my-jobs", "/terms", "/signin"]) {
      expect(isTabRootPath(path)).toBe(false);
    }
  });

  it("sends every non-Feed tab root back to Feed", () => {
    expect(isBackToFeedTabRoot("/feed")).toBe(false);
    expect(isBackToFeedTabRoot("/messages")).toBe(true);
    expect(isBackToFeedTabRoot("/upload")).toBe(true);
    expect(isBackToFeedTabRoot("/profile")).toBe(false);
    expect(isBackToFeedTabRoot("/settings")).toBe(false);
  });

  it("marks Profile, Settings and auth pages as remnant-sensitive", () => {
    for (const path of ["/profile", "/settings", "/signin", "/signup"]) {
      expect(isRemnantPath(path)).toBe(true);
    }
    for (const path of ["/feed", "/post/123", "/messages"]) {
      expect(isRemnantPath(path)).toBe(false);
    }
  });
});

describe("popstate decision helper", () => {
  it("goes to Feed when back lands on a non-Feed tab root entry", () => {
    expect(shouldGoFeedOnPop(null, "/messages")).toBe(true);
    expect(shouldGoFeedOnPop(null, "/notifications")).toBe(true);
    expect(shouldGoFeedOnPop({ idx: 3 }, "/upload")).toBe(true);
  });

  it("stays put when back lands on the guard (arriving from a detail page)", () => {
    expect(shouldGoFeedOnPop({ rcGuard: "/messages" }, "/messages")).toBe(false);
  });

  it("stays put on the conversation list view but treats an open chat as detail", () => {
    expect(shouldGoFeedOnPop(null, "/messages", "")).toBe(true);
    expect(shouldGoFeedOnPop(null, "/messages", "?c=conv-1")).toBe(false);
  });

  it("never redirects from Feed, Profile or detail pages", () => {
    expect(shouldGoFeedOnPop(null, "/feed")).toBe(false);
    expect(shouldGoFeedOnPop(null, "/profile")).toBe(false);
    expect(shouldGoFeedOnPop(null, "/post/123")).toBe(false);
    expect(shouldGoFeedOnPop(null, "/settings")).toBe(false);
  });
});

/**
 * A tiny history simulator that executes machine actions
 * the way Layout does, with React Router style history
 * indexes: router pushes stamp an incrementing idx,
 * replaces keep it, guard and modal pushState entries
 * carry no router idx. Full chained sessions replay
 * against one machine instance.
 */
interface SimEntry {
  url: string;
  state: unknown;
  idx: number;
}

class HistorySim {
  entries: SimEntry[] = [];
  index = 0;
  exited = false;
  machine = new TabBackMachine();

  constructor(startUrl: string, remnants: { url: string; state: unknown }[] = []) {
    let nextIdx = 0;
    for (const remnant of remnants) {
      const stamped =
        typeof remnant.state === "object" && remnant.state !== null
          ? (remnant.state as { idx?: unknown }).idx
          : undefined;
      const idx = typeof stamped === "number" ? stamped : nextIdx;
      nextIdx = Math.max(nextIdx, idx + 1);
      this.entries.push({ url: remnant.url, state: remnant.state, idx });
    }
    this.entries.push({ url: startUrl, state: { idx: nextIdx }, idx: nextIdx });
    this.index = this.entries.length - 1;
    const { pathname, search } = split(startUrl);
    this.run(this.machine.onLocation(pathname, search, { idx: nextIdx }, "POP"));
  }

  get url(): string {
    return this.entries[this.index].url;
  }

  private run(actions: TabBackAction[]): void {
    for (const action of actions) {
      if (action.type === "navigate" && action.replace) {
        const entry = this.entries[this.index];
        this.entries[this.index] = { url: action.to, state: { idx: entry.idx }, idx: entry.idx };
        const { pathname, search } = split(action.to);
        this.run(this.machine.onLocation(pathname, search, { idx: entry.idx }, "REPLACE"));
      } else if (action.type === "navigate") {
        this.pushEntry(action.to);
      } else if (action.type === "pushGuard") {
        const entry = this.entries[this.index];
        this.entries = this.entries.slice(0, this.index + 1);
        this.entries.push({ url: action.url, state: { rcGuard: action.root }, idx: entry.idx });
        this.index += 1;
        this.machine.noteGuardPushed(action.root);
      } else if (action.type === "back") {
        this.move(-1);
      } else if (action.type === "go") {
        this.move(action.delta);
      }
    }
  }

  private move(delta: number): void {
    const next = this.index + delta;
    if (next < 0) {
      this.exited = true;
      return;
    }
    this.index = next;
    const entry = this.entries[this.index];
    const { pathname, search } = split(entry.url);
    this.run(this.machine.onPop(entry.state, pathname, search));
    if (!this.exited) {
      const now = this.entries[this.index];
      const parts = split(now.url);
      this.run(this.machine.onLocation(parts.pathname, parts.search, now.state, "POP"));
    }
  }

  private pushEntry(url: string): void {
    const idx = this.entries[this.index].idx + 1;
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ url, state: { idx }, idx });
    this.index += 1;
    const { pathname, search } = split(url);
    this.run(this.machine.onLocation(pathname, search, { idx }, "PUSH"));
  }

  tapTab(target: string): void {
    this.run(this.machine.tabTap(target));
  }

  /** Avatar tap: a forward push to Profile. */
  tapAvatar(): void {
    this.run(this.machine.tabTap("/profile"));
  }

  /** A router push: detail page, Link CTA, chat open. */
  push(url: string): void {
    this.pushEntry(url);
  }

  /** useModalHistory pushes a same-URL marked entry. */
  pushModal(): void {
    const entry = this.entries[this.index];
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ url: entry.url, state: { rcModal: "modal-1" }, idx: entry.idx });
    this.index += 1;
  }

  /** Sign-in completed: reset, then replace landing on Feed. */
  authLanding(): void {
    this.machine.reset();
    const entry = this.entries[this.index];
    this.entries[this.index] = { url: "/feed", state: { idx: entry.idx }, idx: entry.idx };
    this.run(this.machine.onLocation("/feed", "", { idx: entry.idx }, "REPLACE"));
  }

  back(): void {
    this.move(-1);
  }

  forward(): void {
    this.move(1);
  }
}

const split = (url: string): { pathname: string; search: string } => {
  const q = url.indexOf("?");
  return q === -1 ? { pathname: url, search: "" } : { pathname: url.slice(0, q), search: url.slice(q) };
};

describe("chained audit sessions", () => {
  it("(a) seeker sign-in remnants never resurface through a tab hop", () => {
    // Previous session left Profile and Settings entries
    // below the sign-in entry; sign-in replaced it with
    // Feed. Back must never land on either remnant.
    const sim = new HistorySim("/feed", [
      { url: "/profile", state: { idx: 1 } },
      { url: "/settings", state: { idx: 2 } },
    ]);
    sim.tapTab("/feed?segment=jobs");
    sim.tapTab("/upload");
    sim.tapTab("/messages");
    sim.tapTab("/notifications");
    sim.tapTab("/feed");
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("(a2) seeker hop after a Navigate sign-in landing stays on Feed", () => {
    const sim = new HistorySim("/feed");
    sim.tapAvatar();
    sim.push("/settings");
    // Sign out to /signin, then sign back in: the machine
    // resets and the landing replaces the sign-in entry.
    sim.push("/signin");
    sim.authLanding();
    sim.tapTab("/feed?segment=jobs");
    sim.tapTab("/upload");
    sim.tapTab("/messages");
    sim.tapTab("/notifications");
    sim.tapTab("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("(b) employer session: hop, Profile, Post a job, all backs natural", () => {
    const sim = new HistorySim("/feed", [{ url: "/profile", state: { idx: 2 } }]);
    sim.tapTab("/feed?segment=open_to_work");
    sim.tapTab("/upload");
    sim.tapTab("/messages");
    sim.tapTab("/notifications");
    sim.tapTab("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    // Genuine avatar visit: back returns to Feed, and the
    // remnant below still never resurfaces afterwards.
    sim.tapAvatar();
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
    // Profile to "Post a job" is a forward push: back
    // returns to Profile, then Feed.
    sim.tapAvatar();
    sim.push("/upload?mode=hiring");
    expect(sim.url).toBe("/upload?mode=hiring");
    sim.back();
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("(c) detail backs land on the tab root, then Feed", () => {
    const sim = new HistorySim("/feed");
    sim.push("/post/job-1");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.tapTab("/messages");
    sim.push("/messages?c=conv-1");
    sim.back();
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
    // Detail above a pushed tab root returns to that root,
    // then to the page that pushed it.
    sim.tapAvatar();
    sim.push("/messages");
    sim.push("/messages?c=conv-2");
    sim.back();
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("(d) chat back returns to the list, then Feed, in a long session", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/notifications");
    sim.tapTab("/messages");
    sim.push("/messages?c=conv-1");
    expect(sim.url).toBe("/messages?c=conv-1");
    sim.back();
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
    // Forward into the chat again still works.
    sim.forward();
    sim.forward();
    expect(sim.url).toBe("/messages?c=conv-1");
    sim.back();
    expect(sim.url).toBe("/messages");
  });

  it("(e) modal back closes the modal and stays, then backs to Feed", () => {
    const sim = new HistorySim("/feed");
    sim.tapAvatar();
    expect(sim.url).toBe("/profile");
    sim.pushModal();
    sim.back();
    // Modal entry consumed; still on Profile.
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("tab tap from Profile or a detail page collapses to the root", () => {
    const sim = new HistorySim("/feed");
    sim.tapAvatar();
    sim.push("/settings");
    sim.tapTab("/messages");
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("Settings back returns to Profile and stays there", () => {
    const sim = new HistorySim("/feed");
    sim.tapAvatar();
    sim.push("/settings");
    sim.back();
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("back from a profile opened from search returns to the Feed entry", () => {
    const sim = new HistorySim("/feed?segment=open_to_work");
    sim.push("/user/emma-1");
    sim.back();
    expect(sim.url).toBe("/feed?segment=open_to_work");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("a deep-linked detail page backs out naturally, then tab tap roots the shell", () => {
    const sim = new HistorySim("/post/123");
    sim.tapTab("/messages");
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("repeated backs never cycle tabs", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/upload");
    sim.tapTab("/notifications");
    sim.tapAvatar();
    const seen: string[] = [];
    for (let i = 0; i < 6 && !sim.exited; i += 1) {
      sim.back();
      if (!sim.exited) seen.push(sim.url);
    }
    // Back from Profile returns to the Notifications root
    // it was opened from, then Feed, then exit. No tab
    // ever resurfaces twice.
    expect(seen).toEqual(["/notifications", "/feed"]);
    expect(sim.exited).toBe(true);
  });

  it("back from a non-Feed tab root goes to Feed, then exits", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/messages");
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });
});

describe("guard state", () => {
  it("recognises only the tab guard marker", () => {
    expect(isTabRootSentinel({ rcGuard: "/messages" })).toBe(true);
    expect(isTabRootSentinel(null)).toBe(false);
    expect(isTabRootSentinel({ idx: 1 })).toBe(false);
    expect(isTabRootSentinel("rcTabRoot")).toBe(false);
  });
});
