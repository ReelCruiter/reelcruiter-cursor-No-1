import { describe, expect, it } from "vitest";
import {
  buildAnalyzeResumeBody,
  buildModelChain,
  hasSufficientCvText,
  isModelUnavailableError,
  mergeProfileLookupResults,
  parseResumeStoragePath,
  resolveAnalyzeUserId,
  resolveCvTextSource,
  resolveResumePathForUser,
  resumePathFromUrl,
  runModelChain,
  type ModelAttemptOutcome,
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

  it("treats 200+ chars of provided text as sufficient (onboarding text path)", () => {
    expect(hasSufficientCvText("x".repeat(200))).toBe(true);
    expect(hasSufficientCvText(`  ${"x".repeat(200)}  `)).toBe(true);
    expect(hasSufficientCvText("x".repeat(199))).toBe(false);
    expect(hasSufficientCvText("")).toBe(false);
  });

  it("never requires a stored CV when sufficient text is provided", () => {
    const provided = "Barista with three years of cafe experience. ".repeat(6); // >200 chars
    // Missing profile row / empty resume_url must not matter on this path.
    expect(resolveCvTextSource({ providedText: provided, storedText: "" })).toEqual({
      source: "text_provided",
      text: provided.trim(),
    });
    // Stored text never overrides sufficient provided text.
    expect(
      resolveCvTextSource({ providedText: provided, storedText: "stored cv text ".repeat(20) })
    ).toEqual({ source: "text_provided", text: provided.trim() });
  });

  it("falls back to the stored CV only when provided text is insufficient", () => {
    const stored = "Stored CV text with enough content to analyse properly.";
    expect(resolveCvTextSource({ providedText: "", storedText: stored })).toEqual({
      source: "stored_cv",
      text: stored,
    });
    expect(resolveCvTextSource({ providedText: "tiny", storedText: stored })).toEqual({
      source: "stored_cv",
      text: stored,
    });
  });

  it("uses short-but-usable provided text rather than 404ing with no stored CV", () => {
    const short = "Barista, Amsterdam, three years experience.";
    expect(resolveCvTextSource({ providedText: short, storedText: "" })).toEqual({
      source: "text_provided",
      text: short,
    });
    expect(resolveCvTextSource({ providedText: "hi", storedText: "" })).toEqual({
      source: "none",
      text: "",
    });
    expect(resolveCvTextSource({ providedText: "", storedText: "" })).toEqual({
      source: "none",
      text: "",
    });
  });

  it("resolves the profile by user_id first, then id, preserving query errors", () => {
    const url = "https://x.supabase.co/storage/v1/object/public/resumes/u1/resume-1.pdf";
    expect(
      mergeProfileLookupResults({ data: { resume_url: url }, error: null }, null)
    ).toEqual({ found: true, lookup: "found_by_user_id", resumeUrl: url, errorCode: null });

    expect(
      mergeProfileLookupResults(
        { data: null, error: null },
        { data: { resume_url: url }, error: null }
      )
    ).toEqual({ found: true, lookup: "found_by_id", resumeUrl: url, errorCode: null });

    expect(mergeProfileLookupResults({ data: null, error: null }, { data: null, error: null })).toEqual(
      { found: false, lookup: "not_found", resumeUrl: "", errorCode: null }
    );

    expect(
      mergeProfileLookupResults(
        { data: null, error: { code: "42703", message: "column missing" } },
        { data: null, error: null }
      )
    ).toEqual({ found: false, lookup: "query_error", resumeUrl: "", errorCode: "42703" });

    // A found row with an empty resume_url is found, just without a CV.
    expect(
      mergeProfileLookupResults({ data: { resume_url: null }, error: null }, null)
    ).toEqual({ found: true, lookup: "found_by_user_id", resumeUrl: "", errorCode: null });
  });

  it("builds the Groq model chain with the available model first", () => {
    expect(buildModelChain("Groq")).toEqual([
      "llama-3.1-8b-instant",
      "llama-3.3-70b-versatile",
    ]);
    expect(buildModelChain("OpenAI")).toEqual(["gpt-4o-mini"]);
  });

  it("puts an env model override first in the chain without duplicates", () => {
    expect(buildModelChain("Groq", "llama-3.3-70b-versatile")).toEqual([
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
    ]);
    expect(buildModelChain("Groq", "custom-model-x")).toEqual([
      "custom-model-x",
      "llama-3.1-8b-instant",
      "llama-3.3-70b-versatile",
    ]);
    expect(buildModelChain("Groq", "  ")).toEqual([
      "llama-3.1-8b-instant",
      "llama-3.3-70b-versatile",
    ]);
    expect(buildModelChain("Groq", null)).toEqual([
      "llama-3.1-8b-instant",
      "llama-3.3-70b-versatile",
    ]);
  });

  it("recognises Groq's 404 model_not_found as a model-unavailable error", () => {
    const groq404 =
      '{"error":{"message":"The model `llama-3.3-70b-versatile` does not exist or you do not have access to it.","type":"invalid_request_error","code":"model_not_found"}}';
    expect(isModelUnavailableError(404, groq404)).toBe(true);
    expect(isModelUnavailableError(400, "Invalid model: gpt-9 does not exist")).toBe(true);
    // A bare 404 with no model reference is not a model error.
    expect(isModelUnavailableError(404, "Not Found")).toBe(false);
    // Other failures are not model errors.
    expect(isModelUnavailableError(500, "model exploded")).toBe(false);
    expect(isModelUnavailableError(401, "invalid api key for model")).toBe(false);
    expect(isModelUnavailableError(429, "rate limit")).toBe(false);
  });

  it("falls through to the next model on model_not_found and succeeds", async () => {
    const tried: string[] = [];
    const result = await runModelChain<string>(
      buildModelChain("Groq", "llama-3.3-70b-versatile"),
      async (model): Promise<ModelAttemptOutcome<string>> => {
        tried.push(model);
        if (model === "llama-3.3-70b-versatile") {
          return {
            kind: "model_unavailable",
            error: "model_not_found",
            providerStatus: 404,
          };
        }
        return { kind: "success", value: "bio text" };
      }
    );
    expect(result).toEqual({
      ok: true,
      value: "bio text",
      model: "llama-3.1-8b-instant",
      attempts: 2,
    });
    expect(tried).toEqual(["llama-3.3-70b-versatile", "llama-3.1-8b-instant"]);
  });

  it("returns provider_error with the attempts count when every model fails", async () => {
    const result = await runModelChain<string>(buildModelChain("Groq"), async () => ({
      kind: "model_unavailable",
      error: "model_not_found",
      providerStatus: 404,
    }));
    expect(result).toEqual({
      ok: false,
      code: "provider_error",
      error: "model_not_found",
      attempts: 2,
      providerStatus: 404,
      model: "llama-3.3-70b-versatile",
    });
  });

  it("retries the same model once on a transient failure", async () => {
    let calls = 0;
    const result = await runModelChain<string>(buildModelChain("Groq"), async () => {
      calls++;
      if (calls === 1) return { kind: "transient", error: "HTTP 503", providerStatus: 503 };
      return { kind: "success", value: "bio text" };
    });
    expect(result).toEqual({
      ok: true,
      value: "bio text",
      model: "llama-3.1-8b-instant",
      attempts: 2,
    });
  });

  it("stops immediately on a fatal quota failure", async () => {
    let calls = 0;
    const result = await runModelChain<string>(buildModelChain("Groq"), async () => {
      calls++;
      return { kind: "fatal", error: "quota exceeded", code: "provider_quota", providerStatus: 429 };
    });
    expect(calls).toBe(1);
    expect(result).toEqual({
      ok: false,
      code: "provider_quota",
      error: "quota exceeded",
      attempts: 1,
      providerStatus: 429,
      model: "llama-3.1-8b-instant",
    });
  });

  it("retries a rejected response with feedback about what was wrong", async () => {
    const feedbacks: Array<string | null> = [];
    const result = await runModelChain<string>(buildModelChain("Groq"), async (_model, ctx) => {
      feedbacks.push(ctx.feedback);
      if (ctx.feedback === null) {
        return { kind: "content_rejected", error: "the bio had 5 words", code: "bio_rejected" };
      }
      return { kind: "success", value: "bio text" };
    });
    expect(feedbacks).toEqual([null, "the bio had 5 words"]);
    expect(result.ok).toBe(true);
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
