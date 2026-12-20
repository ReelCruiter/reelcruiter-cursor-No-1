import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TopBarSearch from "@/components/TopBarSearch";
import { useFeedSearchStore } from "@/lib/feedSearchStore";
import { searchPlaceholderForMode } from "@/lib/navTabs";

/** Mirrors how TopBar wires the field to the shared store. */
function Harness({ mode }: { mode: "live" | "jump" }) {
  const search = useFeedSearchStore((s) => s.search);
  const setSearch = useFeedSearchStore((s) => s.setSearch);
  const clearSearch = useFeedSearchStore((s) => s.clearSearch);
  return (
    <TopBarSearch
      mode={mode}
      isHiring={false}
      placeholder={searchPlaceholderForMode(false)}
      value={search}
      onChange={setSearch}
      onClear={clearSearch}
      onJump={() => {}}
    />
  );
}

describe("TopBarSearch", () => {
  beforeEach(() => {
    useFeedSearchStore.setState({ search: "" });
  });

  it("live mode renders exactly one search input and typing drives the feed store", () => {
    render(<Harness mode="live" />);
    const inputs = screen.getAllByPlaceholderText("Search jobs, companies, location…");
    expect(inputs).toHaveLength(1);
    fireEvent.change(inputs[0], { target: { value: "barista Amsterdam" } });
    expect(useFeedSearchStore.getState().search).toBe("barista Amsterdam");
  });

  it("live mode shows a clear button once text is present and clearing empties the store", () => {
    useFeedSearchStore.setState({ search: "barista" });
    render(<Harness mode="live" />);
    fireEvent.click(screen.getByLabelText("Clear search"));
    expect(useFeedSearchStore.getState().search).toBe("");
    expect(screen.queryByLabelText("Clear search")).toBeNull();
  });

  it("jump mode renders no input and calls onJump when tapped", () => {
    const onJump = vi.fn();
    render(
      <TopBarSearch
        mode="jump"
        isHiring={false}
        placeholder={searchPlaceholderForMode(false)}
        value=""
        onChange={() => {}}
        onClear={() => {}}
        onJump={onJump}
      />
    );
    expect(screen.queryByPlaceholderText("Search jobs, companies, location…")).toBeNull();
    fireEvent.click(screen.getByLabelText("Search"));
    expect(onJump).toHaveBeenCalledTimes(1);
  });

  it("the Feed page renders no search input of its own (the top bar field is the only one)", () => {
    const feed = readFileSync("src/pages/Feed.tsx", "utf8");
    expect(feed).not.toContain('id="feed-search-input"');
    expect(feed).not.toContain("searchPlaceholderForMode");
    const topBarSearch = readFileSync("src/components/TopBarSearch.tsx", "utf8");
    expect(topBarSearch).toContain('id="feed-search-input"');
  });

  it("reports focus changes so the top bar can stay visible while typing", () => {
    const onFocusChange = vi.fn();
    render(
      <TopBarSearch
        mode="live"
        isHiring={true}
        placeholder={searchPlaceholderForMode(true)}
        value=""
        onChange={() => {}}
        onClear={() => {}}
        onJump={() => {}}
        onFocusChange={onFocusChange}
      />
    );
    const input = screen.getByPlaceholderText("Search job seeker profiles by name or location…");
    fireEvent.focus(input);
    expect(onFocusChange).toHaveBeenCalledWith(true);
    fireEvent.blur(input);
    expect(onFocusChange).toHaveBeenCalledWith(false);
  });
});
