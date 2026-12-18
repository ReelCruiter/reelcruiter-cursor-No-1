import { describe, expect, it } from "vitest";
import {
  buildAnalyzeResumeBody,
  parseResumeStoragePath,
  resolveAnalyzeUserId,
  resolveResumePathForUser,
  resumePathFromUrl,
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

  it("includes the explicit resumePath when the client already uploaded the CV", () => {
    const body = buildAnalyzeResumeBody(
      "CV text here",
      { skills: [], experiences: [], name: "Jane", city: "", country: "" },
      "user-123",
      "user-123/resume-1797583629432.pdf"
    );
    expect(body.resumePath).toBe("user-123/resume-1797583629432.pdf");
  });

  it("parses the storage path out of the profile's stored resume_url", () => {
    const url =
      "https://qubhkwpuqkmezvvphsvw.supabase.co/storage/v1/object/public/resumes/ff1e4869-0000-0000-0000-000000000000/resume-1797583629432.pdf";
    expect(parseResumeStoragePath(url)).toEqual({
      bucket: "resumes",
      path: "ff1e4869-0000-0000-0000-000000000000/resume-1797583629432.pdf",
    });
    expect(resumePathFromUrl(url)).toBe(
      "ff1e4869-0000-0000-0000-000000000000/resume-1797583629432.pdf"
    );
    expect(resumePathFromUrl("data:application/pdf;base64,AAAA")).toBe("");
    expect(resumePathFromUrl("")).toBe("");
  });

  it("resolves the CV path from the stored profile reference", () => {
    expect(resolveResumePathForUser("auth-1", "auth-1/resume-1.pdf", undefined)).toEqual({
      ok: true,
      path: "auth-1/resume-1.pdf",
      source: "profile",
    });
    expect(resolveResumePathForUser("auth-1", "", undefined)).toEqual({
      ok: true,
      path: "",
      source: "none",
    });
  });

  it("honours an explicit resumePath only when it belongs to the caller", () => {
    // Matches the profile's stored reference (uploads may be keyed by a
    // folder id that differs from the auth id).
    expect(
      resolveResumePathForUser("auth-1", "folder-9/resume-1.pdf", "folder-9/resume-1.pdf")
    ).toEqual({ ok: true, path: "folder-9/resume-1.pdf", source: "body" });
    // Under the caller's own auth folder.
    expect(resolveResumePathForUser("auth-1", "", "auth-1/resume-2.pdf")).toEqual({
      ok: true,
      path: "auth-1/resume-2.pdf",
      source: "body",
    });
    // Someone else's CV is rejected.
    expect(resolveResumePathForUser("auth-1", "auth-1/resume-1.pdf", "auth-2/resume-1.pdf")).toEqual({
      ok: false,
      status: 403,
      code: "resume_path_mismatch",
    });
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
