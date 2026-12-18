import { describe, expect, it } from "vitest";
import {
  buildAnalyzeResumeBody,
  resolveAnalyzeUserId,
} from "@/lib/analyzeResumeContract";

describe("Step 1.1 analyze-resume contract", () => {
  it("builds a payload that includes the userId, text and hints", () => {
    const body = buildAnalyzeResumeBody(
      "CV text here",
      { skills: [], experiences: [], name: "Jane", city: "Amsterdam", country: "Netherlands" },
      "user-123"
    );
    expect(body.userId).toBe("user-123");
    expect(body.text).toBe("CV text here");
    expect(body.hints).toEqual({ name: "Jane", city: "Amsterdam", country: "Netherlands" });
  });

  it("uses the JWT user id as the primary identity", () => {
    expect(resolveAnalyzeUserId("user-123", "user-123")).toEqual({ ok: true, userId: "user-123" });
    expect(resolveAnalyzeUserId("user-123", undefined)).toEqual({ ok: true, userId: "user-123" });
  });

  it("rejects a body userId that does not match the JWT user", () => {
    expect(resolveAnalyzeUserId("user-123", "someone-else")).toEqual({
      ok: false,
      status: 403,
      code: "user_mismatch",
    });
  });

  it("falls back to the body userId only when no JWT user is resolvable", () => {
    expect(resolveAnalyzeUserId(null, "user-123")).toEqual({ ok: true, userId: "user-123" });
    expect(resolveAnalyzeUserId(undefined, "  user-123  ")).toEqual({ ok: true, userId: "user-123" });
  });

  it("rejects calls with no identity at all", () => {
    expect(resolveAnalyzeUserId(null, undefined)).toEqual({
      ok: false,
      status: 401,
      code: "unauthorized",
    });
    expect(resolveAnalyzeUserId("", "")).toEqual({
      ok: false,
      status: 401,
      code: "unauthorized",
    });
    expect(resolveAnalyzeUserId(null, 42)).toEqual({
      ok: false,
      status: 401,
      code: "unauthorized",
    });
  });
});
