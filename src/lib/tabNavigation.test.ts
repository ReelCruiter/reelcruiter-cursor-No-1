import { describe, expect, it, vi } from "vitest";
import { isModifiedClick, tabLinkClick } from "./tabNavigation";

describe("nav modifier clicks", () => {
  it("ctrl/cmd/shift/alt and middle clicks belong to the browser", () => {
    expect(isModifiedClick({ button: 0 })).toBe(false);
    expect(isModifiedClick({ button: 0, ctrlKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, metaKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, shiftKey: true })).toBe(true);
    expect(isModifiedClick({ button: 0, altKey: true })).toBe(true);
    expect(isModifiedClick({ button: 1 })).toBe(true);
  });

  it("modified clicks are not preventDefaulted", () => {
    const preventDefault = vi.fn();
    tabLinkClick({ button: 0, ctrlKey: true, preventDefault }, "/feed");
    expect(preventDefault).not.toHaveBeenCalled();
    tabLinkClick({ button: 0, preventDefault }, "/feed");
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });
});
