import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  TOAST_DESKTOP_MIN_WIDTH_PX,
  toastPositionForViewport,
} from "./toastPosition";

describe("toast position", () => {
  it("keeps top-centre on phones and tablets", () => {
    expect(toastPositionForViewport(360)).toBe("top-center");
    expect(toastPositionForViewport(768)).toBe("top-center");
    expect(toastPositionForViewport(1023)).toBe("top-center");
  });

  it("moves to bottom-right on desktop so toasts clear the first content rows", () => {
    expect(toastPositionForViewport(TOAST_DESKTOP_MIN_WIDTH_PX)).toBe(
      "bottom-right",
    );
    expect(toastPositionForViewport(1920)).toBe("bottom-right");
  });

  it("the Toaster uses the responsive position and App does not pin one", () => {
    const sonner = readFileSync("src/components/ui/sonner.tsx", "utf8");
    expect(sonner).toContain("toastPositionForViewport");
    expect(sonner).toContain("position={position}");
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).not.toContain('position="top-center"');
  });
});
