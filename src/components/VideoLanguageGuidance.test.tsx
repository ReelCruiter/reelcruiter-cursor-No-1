import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import VideoLanguageGuidance from "@/components/VideoLanguageGuidance";

describe("VideoLanguageGuidance", () => {
  it("renders the exact approved wording once", () => {
    render(<VideoLanguageGuidance />);
    expect(
      screen.getAllByText(
        "Speak in the language used where the job is. In Amsterdam, use Dutch or English.",
      ),
    ).toHaveLength(1);
  });
});
