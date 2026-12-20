import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import LanguagePicker from "@/components/LanguagePicker";
import { ALL_LANGUAGES, MAX_LANGUAGES } from "@/lib/languages";

function Harness({ initial = [] as string[] }) {
  const [value, setValue] = useState<string[]>(initial);
  return <LanguagePicker value={value} onChange={setValue} />;
}

describe("LanguagePicker", () => {
  it("suggests languages while typing and adds the tapped one as a chip", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Type a language"), { target: { value: "urd" } });
    fireEvent.click(screen.getByRole("option", { name: "Urdu" }));
    expect(screen.getByLabelText("Remove Urdu")).toBeInTheDocument();
  });

  it("offers a custom add for typed languages outside the list", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Type a language"), { target: { value: "klingon" } });
    fireEvent.click(screen.getByRole("option", { name: /Add/ }));
    expect(screen.getByLabelText("Remove Klingon")).toBeInTheDocument();
  });

  it("does not offer a language that is already selected", () => {
    render(<Harness initial={["Urdu"]} />);
    fireEvent.change(screen.getByLabelText("Type a language"), { target: { value: "urdu" } });
    expect(screen.queryByRole("option", { name: "Urdu" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("quick-adds common languages and hides selected ones from the quick list", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Dutch" }));
    expect(screen.getByLabelText("Remove Dutch")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dutch" })).not.toBeInTheDocument();
  });

  it("removes a chip with its x button", () => {
    render(<Harness initial={["Urdu"]} />);
    fireEvent.click(screen.getByLabelText("Remove Urdu"));
    expect(screen.queryByLabelText("Remove Urdu")).not.toBeInTheDocument();
  });

  it("shows the cap note at MAX_LANGUAGES and stops suggesting", () => {
    render(<Harness initial={ALL_LANGUAGES.slice(0, MAX_LANGUAGES)} />);
    expect(screen.getByText(new RegExp(`up to ${MAX_LANGUAGES} languages`))).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Type a language"), { target: { value: "klingon" } });
    expect(screen.queryByRole("option", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("adds the first suggestion on Enter", () => {
    render(<Harness />);
    const input = screen.getByLabelText("Type a language");
    fireEvent.change(input, { target: { value: "urdu" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByLabelText("Remove Urdu")).toBeInTheDocument();
  });
});
