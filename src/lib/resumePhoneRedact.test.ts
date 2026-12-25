import { describe, expect, it } from "vitest";
import { findPhoneBoxesInLine, isLikelyPhone } from "@/lib/resumePhoneRedact";

describe("isLikelyPhone", () => {
  it("accepts common phone formats", () => {
    expect(isLikelyPhone("+44 7700 900123")).toBe(true);
    expect(isLikelyPhone("(555) 123-4567")).toBe(true);
    expect(isLikelyPhone("07700 900123")).toBe(true);
  });

  it("rejects dates and short numbers", () => {
    expect(isLikelyPhone("2019-2023")).toBe(false);
    expect(isLikelyPhone("12345")).toBe(false);
    expect(isLikelyPhone("hello@example.com")).toBe(false);
  });
});

describe("findPhoneBoxesInLine", () => {
  it("finds a phone number segment in line text", () => {
    const line = {
      text: "Phone: +44 7700 900123",
      segments: [
        {
          str: "Phone: +44 7700 900123",
          x: 40,
          y: 100,
          width: 180,
          height: 12,
          charStart: 0,
          charEnd: 24,
        },
      ],
    };

    const boxes = findPhoneBoxesInLine(line);
    expect(boxes.length).toBeGreaterThan(0);
  });
});

import { findContactBoxesInLine } from "@/lib/resumePhoneRedact";

describe("contact-only redaction (Gabriella CV 2026-12-25)", () => {
  const seg = (str: string, x: number, start: number) => ({
    str, x, y: 100, width: str.length * 6, height: 12,
    charStart: start, charEnd: start + str.length,
  });
  it("date ranges are not phones", () => {
    expect(isLikelyPhone("08.2023 - 12.2025")).toBe(false);
    expect(isLikelyPhone("01.2020-06.2022")).toBe(false);
    expect(isLikelyPhone("Jan 2020 - Dec 2022")).toBe(false);
  });
  it("experience line gets no box", () => {
    const text = "08.2023 - 12.2025 Cafe Example";
    expect(findContactBoxesInLine({ text, segments: [seg(text, 40, 0)] })).toEqual([]);
  });
  it("postcode and city stay visible", () => {
    const text = "NW2 3TN London";
    expect(findContactBoxesInLine({ text, segments: [seg(text, 40, 0)] })).toEqual([]);
  });
  it("email covered only", () => {
    const text = "Mail: a@example.com Amsterdam";
    const boxes = findContactBoxesInLine({ text, segments: [seg(text, 40, 0)] });
    expect(boxes.length).toBeGreaterThan(0);
  });
});
