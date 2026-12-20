import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import Logo from "@/components/Logo";
import TopBarSearch from "@/components/TopBarSearch";
import { TOPBAR_HEIGHT_PX } from "@/lib/navTabs";

/**
 * Top bar alignment contract: logo mark, search field, filter
 * button and avatar all share one 40px (h-10) control height in
 * a single centred row, and the bar itself stays 56px tall on
 * every page. The logo SVG is block-level so it cannot ride on
 * a text baseline and appear raised.
 */
describe("top bar alignment", () => {
  it("logo mark is block-level at 40px for the top bar size", () => {
    const { container } = render(
      <MemoryRouter>
        <Logo variant="icon" size="md" href="/feed" replace />
      </MemoryRouter>
    );
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("width")).toBe("40");
    expect(svg?.getAttribute("height")).toBe("40");
    expect(svg?.getAttribute("class")).toContain("block");
  });

  it("search field is 40px tall in both modes", () => {
    const { container, rerender } = render(
      <TopBarSearch
        mode="live"
        isHiring={false}
        placeholder="Search"
        value=""
        onChange={() => {}}
        onClear={() => {}}
        onJump={() => {}}
      />
    );
    expect(container.querySelector("#feed-search-input")?.parentElement?.className).toContain("h-10");

    rerender(
      <TopBarSearch
        mode="jump"
        isHiring={false}
        placeholder="Search"
        value=""
        onChange={() => {}}
        onClear={() => {}}
        onJump={() => {}}
      />
    );
    expect(screen.getByRole("button", { name: "Search" }).className).toContain("h-10");
  });

  it("top bar source keeps one centred 40px row and a fixed 56px bar", () => {
    const topBar = readFileSync("src/components/TopBar.tsx", "utf8");
    expect(topBar).toContain("h-14");
    expect(topBar).toContain("flex items-center gap-2 sm:gap-3 h-full");
    expect(topBar).toContain("flex items-center h-10");
    expect(topBar).toContain('size="md"');
    expect(topBar).toContain("w-10 h-10");
    expect(topBar).toContain("!w-10 !h-10");
    expect(TOPBAR_HEIGHT_PX).toBe(56);
  });

  it("detail back rows use the same 40px height", () => {
    for (const page of ["PostDetail", "Applications", "UserProfile", "JobApplications"]) {
      const source = readFileSync(`src/pages/${page}.tsx`, "utf8");
      expect(source, page).toContain("h-10");
    }
    const messages = readFileSync("src/pages/Messages.tsx", "utf8");
    expect(messages).toContain("w-10 h-10 flex items-center justify-center");
  });
});
