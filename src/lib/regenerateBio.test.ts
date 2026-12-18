import { describe, expect, it } from "vitest";
import { regenerateBioDecision } from "@/lib/regenerateBio";

describe("regenerateBioDecision", () => {
  it("applies directly when the bio is empty or untouched", () => {
    expect(regenerateBioDecision({ bio: "", bioUserEdited: false }, "Fresh AI bio")).toBe("apply");
    expect(
      regenerateBioDecision({ bio: "Old AI bio", bioUserEdited: false }, "Fresh AI bio")
    ).toBe("apply");
  });

  it("asks before replacing a hand-edited bio", () => {
    expect(
      regenerateBioDecision({ bio: "My own words", bioUserEdited: true }, "Fresh AI bio")
    ).toBe("review");
  });

  it("ignores empty or identical suggestions", () => {
    expect(regenerateBioDecision({ bio: "Mine", bioUserEdited: true }, "")).toBe("ignore");
    expect(regenerateBioDecision({ bio: "Same", bioUserEdited: true }, "Same")).toBe("ignore");
  });
});
