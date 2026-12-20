import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_MOUNTED_VIDEOS,
  distanceToViewportPx,
  isWithinMountWindow,
  mountedVideoCount,
  registerVideoWindow,
  reportVideoDistance,
  requestVideoMount,
  resetVideoWindowing,
  selectMountedIds,
} from "@/lib/videoWindowing";

afterEach(() => resetVideoWindowing());

describe("distanceToViewportPx", () => {
  const viewport = { top: 0, bottom: 800 };

  it("is 0 when the card overlaps the viewport", () => {
    expect(distanceToViewportPx({ top: 100, bottom: 400 }, viewport)).toBe(0);
    expect(distanceToViewportPx({ top: -200, bottom: 100 }, viewport)).toBe(0);
  });

  it("measures the gap above and below", () => {
    expect(distanceToViewportPx({ top: 1000, bottom: 1300 }, viewport)).toBe(200);
    expect(distanceToViewportPx({ top: -500, bottom: -100 }, viewport)).toBe(100);
  });
});

describe("isWithinMountWindow", () => {
  it("keeps cards within two viewport heights mounted", () => {
    expect(isWithinMountWindow(0, 800)).toBe(true);
    expect(isWithinMountWindow(1600, 800)).toBe(true);
    expect(isWithinMountWindow(1601, 800)).toBe(false);
    expect(isWithinMountWindow(5000, 800)).toBe(false);
  });
});

describe("selectMountedIds", () => {
  it("mounts the nearest cards up to the cap", () => {
    const candidates = Array.from({ length: 10 }, (_, i) => ({
      id: `card-${i}`,
      distancePx: i * 300,
    }));
    const mounted = selectMountedIds(candidates);
    expect(mounted.size).toBe(MAX_MOUNTED_VIDEOS);
    expect([...mounted]).toEqual([
      "card-0",
      "card-1",
      "card-2",
      "card-3",
      "card-4",
      "card-5",
    ]);
  });

  it("mounts everything when under the cap", () => {
    const mounted = selectMountedIds([
      { id: "a", distancePx: 900 },
      { id: "b", distancePx: 0 },
    ]);
    expect(mounted).toEqual(new Set(["a", "b"]));
  });

  it("priority (tapped) cards mount ahead of nearer ones", () => {
    const candidates = [
      { id: "near-1", distancePx: 0 },
      { id: "near-2", distancePx: 100 },
      { id: "tapped", distancePx: 1500, priority: true },
    ];
    const mounted = selectMountedIds(candidates, new Set(), 2);
    expect(mounted).toEqual(new Set(["tapped", "near-1"]));
  });

  it("hysteresis keeps an incumbent mounted over a slightly nearer rival", () => {
    const candidates = [
      { id: "incumbent", distancePx: 500 },
      { id: "rival", distancePx: 400 },
    ];
    const mounted = selectMountedIds(candidates, new Set(["incumbent"]), 1);
    expect(mounted).toEqual(new Set(["incumbent"]));
    // Without incumbency the nearer rival wins.
    expect(selectMountedIds(candidates, new Set(), 1)).toEqual(new Set(["rival"]));
  });
});

describe("windowing registry", () => {
  it("mounts on approach and unmounts beyond the window", () => {
    const states: boolean[] = [];
    registerVideoWindow("a", (m) => states.push(m));
    reportVideoDistance("a", 1200);
    expect(states).toEqual([true]);
    reportVideoDistance("a", null);
    expect(states).toEqual([true, false]);
    reportVideoDistance("a", 300);
    expect(states).toEqual([true, false, true]);
  });

  it("caps mounted videos at six and evicts the farthest", () => {
    const mounted = new Map<string, boolean>();
    for (let i = 0; i < 9; i += 1) {
      const id = `card-${i}`;
      registerVideoWindow(id, (m) => mounted.set(id, m));
      reportVideoDistance(id, i * 200);
    }
    expect(mountedVideoCount()).toBe(MAX_MOUNTED_VIDEOS);
    expect(mounted.get("card-8")).toBeFalsy();
    // Scrolling: the far card approaches, the nearest leaves.
    reportVideoDistance("card-0", null);
    reportVideoDistance("card-8", 50);
    expect(mounted.get("card-8")).toBe(true);
    expect(mountedVideoCount()).toBe(MAX_MOUNTED_VIDEOS);
  });

  it("a tap mounts a poster card ahead of the queue", () => {
    const mounted = new Map<string, boolean>();
    for (let i = 0; i < 6; i += 1) {
      const id = `near-${i}`;
      registerVideoWindow(id, (m) => mounted.set(id, m));
      reportVideoDistance(id, i * 100);
    }
    registerVideoWindow("tapped", (m) => mounted.set("tapped", m));
    reportVideoDistance("tapped", 1400);
    expect(mounted.get("tapped")).toBeFalsy();
    requestVideoMount("tapped");
    expect(mounted.get("tapped")).toBe(true);
    expect(mountedVideoCount()).toBe(MAX_MOUNTED_VIDEOS);
  });

  it("unregistering frees a mount slot for the next card", () => {
    const mounted = new Map<string, boolean>();
    const unregisters: Array<() => void> = [];
    for (let i = 0; i < 7; i += 1) {
      const id = `card-${i}`;
      unregisters.push(registerVideoWindow(id, (m) => mounted.set(id, m)));
      reportVideoDistance(id, i * 100);
    }
    expect(mounted.get("card-6")).toBeFalsy();
    unregisters[0]();
    expect(mounted.get("card-6")).toBe(true);
  });
});
