import { describe, expect, it } from "vitest";
import {
  TabBackMachine,
  isBackToFeedTabRoot,
  isTabRootPath,
  isTabRootSentinel,
  shouldGoFeedOnPop,
  type TabBackAction,
} from "./tabBack";

describe("tab root paths", () => {
  it("covers the five tab destinations", () => {
    for (const path of ["/feed", "/upload", "/messages", "/notifications", "/profile"]) {
      expect(isTabRootPath(path)).toBe(true);
    }
  });

  it("excludes detail and utility pages", () => {
    for (const path of ["/post/123", "/user/abc", "/settings", "/my-jobs", "/terms", "/signin"]) {
      expect(isTabRootPath(path)).toBe(false);
    }
  });

  it("sends every non-Feed tab root back to Feed", () => {
    expect(isBackToFeedTabRoot("/feed")).toBe(false);
    expect(isBackToFeedTabRoot("/messages")).toBe(true);
    expect(isBackToFeedTabRoot("/profile")).toBe(true);
    expect(isBackToFeedTabRoot("/settings")).toBe(false);
  });
});

describe("popstate decision", () => {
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

  it("never redirects from Feed, so back can exit naturally", () => {
    expect(shouldGoFeedOnPop(null, "/feed")).toBe(false);
  });

  it("never redirects from detail pages", () => {
    expect(shouldGoFeedOnPop(null, "/post/123")).toBe(false);
    expect(shouldGoFeedOnPop(null, "/settings")).toBe(false);
  });
});

/**
 * A tiny history simulator that executes machine actions the
 * way Layout does, so the exact audit sequences can be
 * replayed: tab taps, detail pushes and browser backs.
 */
class HistorySim {
  entries: { url: string; state: unknown }[] = [];
  index = 0;
  exited = false;
  machine = new TabBackMachine();

  constructor(startUrl: string, remnants: { url: string; state: unknown }[] = []) {
    this.entries = [...remnants, { url: startUrl, state: null }];
    this.index = remnants.length;
    const { pathname, search } = split(startUrl);
    this.run(this.machine.onLocation(pathname, search, null, "REPLACE"));
  }

  get url(): string {
    return this.entries[this.index].url;
  }

  private run(actions: TabBackAction[]): void {
    for (const action of actions) {
      if (action.type === "navigate") {
        this.entries[this.index] = { url: action.to, state: null };
        const { pathname, search } = split(action.to);
        this.run(this.machine.onLocation(pathname, search, null, "REPLACE"));
      } else if (action.type === "pushGuard") {
        this.entries = this.entries.slice(0, this.index + 1);
        this.entries.push({ url: action.url, state: { rcGuard: action.root } });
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
    const actions = this.machine.onPop(entry.state, pathname, search);
    this.run(actions);
    if (!this.exited) {
      const now = this.entries[this.index];
      const parts = split(now.url);
      this.run(this.machine.onLocation(parts.pathname, parts.search, now.state, "POP"));
    }
  }

  tapTab(target: string): void {
    this.run(this.machine.tabTap(target));
  }

  pushDetail(url: string): void {
    this.entries = this.entries.slice(0, this.index + 1);
    this.entries.push({ url, state: null });
    this.index += 1;
    const { pathname, search } = split(url);
    this.run(this.machine.onLocation(pathname, search, null, "PUSH"));
  }

  /** A plain Link push onto a tab root (Profile CTA, tiles). */
  pushTabRoot(url: string): void {
    this.pushDetail(url);
  }

  /** Simulate the auth landing reset (sign-in just completed). */
  authLanding(): void {
    this.machine.reset();
  }

  back(): void {
    this.move(-1);
  }
}

const split = (url: string): { pathname: string; search: string } => {
  const q = url.indexOf("?");
  return q === -1 ? { pathname: url, search: "" } : { pathname: url.slice(0, q), search: url.slice(q) };
};

describe("audit back sequences", () => {
  it("tab hopping never resurrects a previous tab on back", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/feed?segment=open_to_work");
    sim.tapTab("/upload");
    sim.tapTab("/messages");
    sim.tapTab("/notifications");
    sim.tapTab("/feed");
    expect(sim.url).toBe("/feed");
    sim.back();
    // Back from Feed exits naturally; it must never land on Alerts.
    expect(sim.exited).toBe(true);
    expect(sim.url).toBe("/feed");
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

  it("back from an open chat returns to the conversation list, then Feed", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/messages");
    sim.pushDetail("/messages?c=conv-1");
    expect(sim.url).toBe("/messages?c=conv-1");
    sim.back();
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("back from Settings returns to Profile and stays there", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    sim.pushDetail("/settings");
    sim.back();
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("back from a profile opened from search returns to the Feed entry", () => {
    const sim = new HistorySim("/feed?segment=open_to_work");
    sim.pushDetail("/user/emma-1");
    sim.back();
    expect(sim.url).toBe("/feed?segment=open_to_work");
  });

  it("tapping a tab from a detail page collapses the stack", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/messages");
    sim.pushDetail("/messages?c=conv-1");
    sim.tapTab("/feed");
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("Upload reached by a Link push from Profile needs only one back to Feed", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    expect(sim.url).toBe("/profile");
    // Profile's "Post a job" CTA is a plain Link push.
    sim.pushTabRoot("/upload?mode=hiring");
    expect(sim.url).toBe("/upload?mode=hiring");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("a tab root pushed from a detail page still collapses to one back", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    sim.pushDetail("/settings");
    sim.pushTabRoot("/messages");
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("detail backs still land on the tab root and stay after a pushed root", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    sim.pushTabRoot("/messages");
    sim.pushDetail("/messages?c=conv-1");
    sim.back();
    expect(sim.url).toBe("/messages");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("back after sign-in never lands on a pre-auth Profile remnant", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    // Sign out and back in: the stack below still holds the
    // Profile root and its guard, but the machine resets.
    sim.authLanding();
    sim.tapTab("/feed");
    sim.tapTab("/upload");
    sim.tapTab("/feed");
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("tab hop back never lands on a pre-auth Profile remnant below the root", () => {
    // Sign-in replaced the sign-in entry with Feed, leaving a
    // Profile entry from the previous session below the root.
    const sim = new HistorySim("/feed", [{ url: "/profile", state: { idx: 2 } }]);
    sim.tapTab("/feed?segment=open_to_work");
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

  it("tab hop back never lands on a pre-auth Profile guard remnant", () => {
    const sim = new HistorySim("/feed", [
      { url: "/profile", state: { idx: 1 } },
      { url: "/profile", state: { rcGuard: "/profile" } },
    ]);
    sim.tapTab("/feed?segment=open_to_work");
    sim.tapTab("/upload");
    sim.tapTab("/messages");
    sim.tapTab("/notifications");
    sim.tapTab("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("genuine avatar Profile visit still backs to Feed, then stays on Feed", () => {
    const sim = new HistorySim("/feed", [{ url: "/profile", state: { idx: 2 } }]);
    sim.tapTab("/profile");
    expect(sim.url).toBe("/profile");
    sim.back();
    expect(sim.url).toBe("/feed");
    // The remnant below must not resurface even though
    // Profile was genuinely visited this session.
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("Upload pushed from Profile after a detail collapse still needs one back", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/profile");
    sim.pushDetail("/settings");
    sim.tapTab("/profile");
    expect(sim.url).toBe("/profile");
    sim.pushTabRoot("/upload?mode=hiring");
    expect(sim.url).toBe("/upload?mode=hiring");
    sim.back();
    expect(sim.url).toBe("/feed");
  });

  it("a deep-linked detail page backs out naturally before any root is armed", () => {
    const sim = new HistorySim("/post/123");
    sim.back();
    expect(sim.exited).toBe(true);
  });

  it("repeated backs never cycle tabs", () => {
    const sim = new HistorySim("/feed");
    sim.tapTab("/upload");
    sim.tapTab("/notifications");
    sim.tapTab("/profile");
    const seen: string[] = [];
    for (let i = 0; i < 5 && !sim.exited; i += 1) {
      sim.back();
      if (!sim.exited) seen.push(sim.url);
    }
    expect(seen).toEqual(["/feed"]);
    expect(sim.exited).toBe(true);
  });
});

describe("guard state", () => {
  it("recognises only the tab guard marker", () => {
    expect(isTabRootSentinel({ rcGuard: "/profile" })).toBe(true);
    expect(isTabRootSentinel(null)).toBe(false);
    expect(isTabRootSentinel({ idx: 1 })).toBe(false);
    expect(isTabRootSentinel("rcTabRoot")).toBe(false);
  });
});
