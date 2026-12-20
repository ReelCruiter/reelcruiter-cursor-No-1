import { describe, expect, it } from "vitest";
import {
  anchorScrollTarget,
  decideRestore,
  feedViewKey,
  pickTopmostAnchor,
  shouldRetryRestore,
  type AnchorCandidate,
  type ScrollAnchor,
} from "@/lib/feedScrollAnchor";
import { EMPTY_FILTERS } from "@/lib/searchFilters";
import { useFeedSearchStore } from "@/lib/feedSearchStore";

const card = (
  id: string,
  top: number,
  bottom: number,
  kind: AnchorCandidate["kind"] = "post",
): AnchorCandidate => ({ kind, id, top, bottom });

describe("pickTopmostAnchor", () => {
  it("anchors on the card crossing the viewport top", () => {
    const anchor = pickTopmostAnchor(
      [card("a", -900, -300), card("b", -120, 480), card("c", 500, 1100)],
      2400,
    );
    expect(anchor).toEqual({ kind: "post", id: "b", offsetTop: -120, scrollY: 2400 });
  });

  it("anchors on a card whose top is exactly at the viewport top", () => {
    const anchor = pickTopmostAnchor([card("a", -600, 0), card("b", 0, 600)], 600);
    expect(anchor?.id).toBe("b");
    expect(anchor?.offsetTop).toBe(0);
  });

  it("anchors on the first card when the viewport is above the list", () => {
    const anchor = pickTopmostAnchor([card("a", 180, 780), card("b", 800, 1400)], 0);
    expect(anchor).toEqual({ kind: "post", id: "a", offsetTop: 180, scrollY: 0 });
  });

  it("anchors on the last card when scrolled past the list end", () => {
    const anchor = pickTopmostAnchor(
      [card("a", -1600, -1000), card("b", -980, -380), card("c", -360, -40)],
      5000,
    );
    expect(anchor?.id).toBe("c");
    expect(anchor?.offsetTop).toBe(-360);
  });

  it("keeps candidate cards as anchors in document order", () => {
    const anchor = pickTopmostAnchor(
      [card("p1", -800, -200), card("cand-1", -60, 140, "candidate")],
      3000,
    );
    expect(anchor).toEqual({
      kind: "candidate",
      id: "cand-1",
      offsetTop: -60,
      scrollY: 3000,
    });
  });

  it("returns null with no cards", () => {
    expect(pickTopmostAnchor([], 100)).toBeNull();
  });
});

describe("anchorScrollTarget", () => {
  const anchor: ScrollAnchor = { kind: "post", id: "b", offsetTop: -120, scrollY: 2400 };

  it("moves down when the card sits lower than its stored offset", () => {
    // Card currently 300px below the viewport top, stored at -120.
    expect(anchorScrollTarget(1000, 300, anchor)).toBe(1420);
  });

  it("moves up when the card sits higher than its stored offset", () => {
    expect(anchorScrollTarget(1420, -200, anchor)).toBe(1340);
  });

  it("is a no-op when the card already sits at its stored offset", () => {
    expect(anchorScrollTarget(1420, -120, anchor)).toBe(1420);
  });
});

describe("decideRestore", () => {
  const anchor: ScrollAnchor = { kind: "post", id: "b", offsetTop: 0, scrollY: 900 };

  it("uses the anchor card when it is still in the list", () => {
    expect(decideRestore(anchor, true)).toBe("anchor");
  });

  it("falls back to raw scrollY when the anchor card is gone", () => {
    expect(decideRestore(anchor, false)).toBe("scrollY");
  });

  it("restores nothing without a stored anchor", () => {
    expect(decideRestore(null, false)).toBe("none");
    expect(decideRestore(undefined, true)).toBe("none");
  });
});

describe("shouldRetryRestore", () => {
  it("retries while the page still sits where the restore left it", () => {
    expect(shouldRetryRestore(1420, 1420)).toBe(true);
    expect(shouldRetryRestore(1420, 1421)).toBe(true);
  });

  it("never fights a user who already scrolled", () => {
    expect(shouldRetryRestore(1420, 1600)).toBe(false);
    expect(shouldRetryRestore(1420, 900)).toBe(false);
  });
});

describe("feedViewKey", () => {
  const base = {
    userId: "user-1",
    isHiring: false,
    segment: "all",
    search: "",
    filters: EMPTY_FILTERS,
  };

  it("is stable for the same view", () => {
    expect(feedViewKey(base)).toBe(feedViewKey({ ...base }));
  });

  it("separates views by user, role, segment, search and filters", () => {
    const key = feedViewKey(base);
    expect(feedViewKey({ ...base, userId: "user-2" })).not.toBe(key);
    expect(feedViewKey({ ...base, isHiring: true })).not.toBe(key);
    expect(feedViewKey({ ...base, segment: "jobs" })).not.toBe(key);
    expect(feedViewKey({ ...base, search: "barista" })).not.toBe(key);
    expect(feedViewKey({ ...base, filters: { ...EMPTY_FILTERS, hasVideo: true } })).not.toBe(
      key,
    );
  });

  it("treats search case and padding as the same view", () => {
    expect(feedViewKey({ ...base, search: " Barista " })).toBe(
      feedViewKey({ ...base, search: "barista" }),
    );
  });
});

describe("feed search store scroll anchors", () => {
  it("saves and reads back an anchor per view key", () => {
    const anchor: ScrollAnchor = { kind: "post", id: "p9", offsetTop: -40, scrollY: 3100 };
    useFeedSearchStore.getState().saveScrollAnchor("view-a", anchor);
    expect(useFeedSearchStore.getState().scrollAnchors["view-a"]).toEqual(anchor);
    expect(useFeedSearchStore.getState().scrollAnchors["view-b"]).toBeUndefined();
  });
});
