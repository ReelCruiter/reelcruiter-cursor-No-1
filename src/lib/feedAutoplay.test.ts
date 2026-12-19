import { describe, expect, it } from "vitest";
import {
  AUTOPLAY_VISIBILITY_THRESHOLD,
  HAVE_METADATA,
  autoplayAllowed,
  isCandidateEligible,
  isReadyToAttemptPlay,
  pickMostVisible,
  selectActiveVideo,
  tapPlayAction,
} from "./feedAutoplay";
import { videoAccessState } from "./videoAccess";

const envOk = { reducedMotion: false, saveData: false };

describe("pickMostVisible (Step 2.4)", () => {
  it("requires at least 60% visibility", () => {
    expect(AUTOPLAY_VISIBILITY_THRESHOLD).toBe(0.6);
    expect(pickMostVisible([{ id: "a", ratio: 0.59 }])).toBeNull();
    expect(pickMostVisible([{ id: "a", ratio: 0.6 }])).toBe("a");
  });

  it("the most visible card wins", () => {
    expect(
      pickMostVisible([
        { id: "a", ratio: 0.7 },
        { id: "b", ratio: 0.95 },
        { id: "c", ratio: 0.61 },
      ])
    ).toBe("b");
  });

  it("ties go to the first card in feed order", () => {
    expect(
      pickMostVisible([
        { id: "a", ratio: 0.8 },
        { id: "b", ratio: 0.8 },
      ])
    ).toBe("a");
  });

  it("ignores invalid ratios and empty lists", () => {
    expect(pickMostVisible([])).toBeNull();
    expect(pickMostVisible([{ id: "a", ratio: Number.NaN }])).toBeNull();
  });
});

describe("autoplayAllowed gates", () => {
  it("allows autoplay normally", () => {
    expect(autoplayAllowed(envOk)).toBe(true);
  });
  it("blocks autoplay for reduced motion", () => {
    expect(autoplayAllowed({ reducedMotion: true, saveData: false })).toBe(false);
  });
  it("blocks autoplay for data saver", () => {
    expect(autoplayAllowed({ reducedMotion: false, saveData: true })).toBe(false);
  });
});

describe("selectActiveVideo", () => {
  const two = [
    { id: "a", ratio: 0.9 },
    { id: "b", ratio: 0.65 },
  ];

  it("plays the most visible card", () => {
    expect(selectActiveVideo({ candidates: two, env: envOk })).toBe("a");
  });

  it("plays nothing when autoplay is gated off", () => {
    expect(
      selectActiveVideo({ candidates: two, env: { reducedMotion: true, saveData: false } })
    ).toBeNull();
    expect(
      selectActiveVideo({ candidates: two, env: { reducedMotion: false, saveData: true } })
    ).toBeNull();
  });

  it("manual tap-play wins and works even when autoplay is gated off", () => {
    expect(
      selectActiveVideo({
        candidates: two,
        env: { reducedMotion: true, saveData: true },
        userPlayId: "b",
      })
    ).toBe("b");
  });

  it("manual play ends when the card leaves the screen", () => {
    expect(
      selectActiveVideo({
        candidates: [
          { id: "a", ratio: 0.9 },
          { id: "b", ratio: 0 },
        ],
        env: envOk,
        userPlayId: "b",
      })
    ).toBe("a");
  });

  it("a user-paused card is not resumed by autoplay", () => {
    expect(
      selectActiveVideo({
        candidates: two,
        env: envOk,
        userPausedIds: new Set(["a"]),
      })
    ).toBeNull();
  });

  it("nothing plays below the threshold", () => {
    expect(
      selectActiveVideo({ candidates: [{ id: "a", ratio: 0.4 }], env: envOk })
    ).toBeNull();
  });
});

describe("isReadyToAttemptPlay (Step 3.2b readiness)", () => {
  it("metadata alone is enough to attempt play", () => {
    // Regression: with preload="metadata" a browser may stop at
    // HAVE_METADATA and never fire loadeddata/canplay until play() is
    // called. Gating readiness on those events deadlocked Ali's
    // community video in the feed while its detail page played.
    expect(HAVE_METADATA).toBe(1);
    expect(isReadyToAttemptPlay(1)).toBe(true);
  });
  it("higher ready states are ready", () => {
    expect(isReadyToAttemptPlay(2)).toBe(true);
    expect(isReadyToAttemptPlay(3)).toBe(true);
    expect(isReadyToAttemptPlay(4)).toBe(true);
  });
  it("nothing loaded yet is not ready", () => {
    expect(isReadyToAttemptPlay(0)).toBe(false);
  });
  it("invalid ready states are not ready", () => {
    expect(isReadyToAttemptPlay(Number.NaN)).toBe(false);
    expect(isReadyToAttemptPlay(-1)).toBe(false);
  });
});

describe("tapPlayAction (Step 3.2b tap-to-play)", () => {
  it("a mounted, paused video always gets a play attempt", () => {
    expect(
      tapPlayAction({ hasElement: true, unsupported: false, paused: true })
    ).toBe("play");
  });
  it("a playing video pauses", () => {
    expect(
      tapPlayAction({ hasElement: true, unsupported: false, paused: false })
    ).toBe("pause");
  });
  it("no element yet opens the post instead of doing nothing", () => {
    expect(
      tapPlayAction({ hasElement: false, unsupported: false, paused: true })
    ).toBe("open-post");
  });
  it("an undecodable video opens the post (honest message there)", () => {
    expect(
      tapPlayAction({ hasElement: true, unsupported: true, paused: true })
    ).toBe("open-post");
    expect(
      tapPlayAction({ hasElement: true, unsupported: true, paused: false })
    ).toBe("open-post");
  });
  it("an ended clip restarts from 0 (Step 3.3)", () => {
    // Ended implies paused; restart must win over plain play so the
    // handler seeks to 0 before play().
    expect(
      tapPlayAction({ hasElement: true, unsupported: false, paused: true, ended: true })
    ).toBe("restart");
    expect(
      tapPlayAction({ hasElement: true, unsupported: false, paused: false, ended: true })
    ).toBe("restart");
  });
  it("ended never overrides the no-element / undecodable cases", () => {
    expect(
      tapPlayAction({ hasElement: false, unsupported: false, paused: true, ended: true })
    ).toBe("open-post");
    expect(
      tapPlayAction({ hasElement: true, unsupported: true, paused: true, ended: true })
    ).toBe("open-post");
  });
  it("a paused, not-ended clip still plain-plays (resume after pause)", () => {
    expect(
      tapPlayAction({ hasElement: true, unsupported: false, paused: true, ended: false })
    ).toBe("play");
  });
});

describe("isCandidateEligible (Step 3.3 resume-after-pause)", () => {
  const base = { hasElement: true, ready: true, unplayable: false, isUserPlay: false };
  it("a ready, playable card is eligible for autoplay", () => {
    expect(isCandidateEligible(base)).toBe(true);
  });
  it("a not-ready card is not an autoplay candidate", () => {
    expect(isCandidateEligible({ ...base, ready: false })).toBe(false);
  });
  it("the just-tapped card stays eligible even if ready is stale", () => {
    // Regression: resume tap called play(), then recompute paused it
    // again because the tapped card was missing from candidates.
    expect(isCandidateEligible({ ...base, ready: false, isUserPlay: true })).toBe(true);
  });
  it("no element or undecodable is never eligible, tap or not", () => {
    expect(isCandidateEligible({ ...base, hasElement: false, isUserPlay: true })).toBe(false);
    expect(isCandidateEligible({ ...base, unplayable: true, isUserPlay: true })).toBe(false);
  });
});

describe("videoAccessState (locked vs error wording)", () => {
  it("signed-out access block shows the sign-in state", () => {
    expect(
      videoAccessState({ accessBlocked: true, error: true, playbackFailed: false })
    ).toBe("locked");
  });
  it("signing failure with a session is a retryable error", () => {
    expect(
      videoAccessState({ accessBlocked: false, error: true, playbackFailed: false })
    ).toBe("error");
  });
  it("playback failure is a retryable error", () => {
    expect(
      videoAccessState({ accessBlocked: false, error: false, playbackFailed: true })
    ).toBe("error");
  });
  it("no failure is ready", () => {
    expect(
      videoAccessState({ accessBlocked: false, error: false, playbackFailed: false })
    ).toBe("ready");
  });
});
