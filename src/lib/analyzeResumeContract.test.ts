import { describe, expect, it } from "vitest";
import {
  buildAiProfileSaveFields,
  buildAnalyzeResumeBody,
  buildExperienceInsertRows,
  buildModelChain,
  buildProfileUpdatePayload,
  classifyCvAiAttempt,
  cvAiResultUsable,
  EMPTY_CV_AI_RESULT,
  mergeCvAiResults,
  sanitizeCvLanguages,
  sanitizeCvPlace,
  type CvAiResult,
  experienceDedupeKey,
  extractMissingColumn,
  hasSufficientCvText,
  insertExperiencesWithColumnFallback,
  isModelUnavailableError,
  isProviderJsonValidationError,
  canonicalCompanyKey,
  experienceYearDedupeKey,
  mergeProfileLookupResults,
  orderAiProviders,
  normalizeExperienceDate,
  runPostAiSaves,
  decodeJwtSubject,
  normalizeResumePath,
  parseResumeStoragePath,
  resolveAnalyzeIdentity,
  resolveBioSaveAction,
  resolveCvTextSource,
  resolveResumePathForUser,
  resumePathFromUrl,
  runModelChain,
  sanitizeCurrentRole,
  sanitizeCvExperiences,
  sanitizeExperienceLevel,
  updateProfileWithColumnFallback,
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

  it("uses the verified JWT user as the identity for an own-CV request", () => {
    expect(
      resolveAnalyzeIdentity({
        verifiedUserId: "user-123",
        jwtSubject: "user-123",
        bodyUserId: "user-123",
      })
    ).toEqual({ ok: true, userId: "user-123", source: "verified", bodyMismatch: false });
    expect(
      resolveAnalyzeIdentity({
        verifiedUserId: "user-123",
        jwtSubject: "user-123",
        bodyUserId: undefined,
      })
    ).toEqual({ ok: true, userId: "user-123", source: "verified", bodyMismatch: false });
  });

  it("never lets a body userId block or replace the JWT identity (2026-12-21 403 regression)", () => {
    // The live failure: a signed-in user's own upload was rejected
    // with 403 before any CV resolution. A disagreeing body id is
    // now ignored and flagged; the JWT identity proceeds.
    expect(
      resolveAnalyzeIdentity({
        verifiedUserId: "user-123",
        jwtSubject: "user-123",
        bodyUserId: "someone-else",
      })
    ).toEqual({ ok: true, userId: "user-123", source: "verified", bodyMismatch: true });
  });

  it("falls back to the decoded JWT subject when Auth verification is unavailable", () => {
    expect(
      resolveAnalyzeIdentity({
        verifiedUserId: null,
        jwtSubject: "user-123",
        bodyUserId: "user-123",
      })
    ).toEqual({ ok: true, userId: "user-123", source: "jwt", bodyMismatch: false });
  });

  it("rejects a body-only identity with no JWT behind it", () => {
    expect(
      resolveAnalyzeIdentity({
        verifiedUserId: null,
        jwtSubject: "",
        bodyUserId: "user-123",
      })
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
  });

  it("decodes the subject from a JWT and rejects non-JWT credentials", () => {
    const b64 = (value: unknown) =>
      Buffer.from(JSON.stringify(value))
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const token = `${b64({ alg: "ES256" })}.${b64({
      sub: "user-123",
      exp: Math.floor(Date.now() / 1000) + 3600,
    })}.signature`;
    expect(decodeJwtSubject(token)).toBe("user-123");
    expect(decodeJwtSubject(`Bearer ${token}`)).toBe("user-123");
    const expired = `${b64({ alg: "ES256" })}.${b64({
      sub: "user-123",
      exp: Math.floor(Date.now() / 1000) - 60,
    })}.signature`;
    expect(decodeJwtSubject(expired)).toBe("");
    expect(decodeJwtSubject("sb_publishable_abc123")).toBe("");
    expect(decodeJwtSubject("")).toBe("");
    expect(decodeJwtSubject(null)).toBe("");
    expect(decodeJwtSubject("not-a-jwt")).toBe("");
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

  it("accepts format variants of the caller's own CV path (2026-12-21 403 regression)", () => {
    // Leading slash, bucket prefix and percent-encoding are the same
    // file; none of them may make the owner look like a stranger.
    expect(normalizeResumePath("/auth-1/resume-1.pdf")).toBe("auth-1/resume-1.pdf");
    expect(normalizeResumePath("resumes/auth-1/resume-1.pdf")).toBe("auth-1/resume-1.pdf");
    expect(normalizeResumePath("auth-1/resume%2D1.pdf")).toBe("auth-1/resume-1.pdf");
    expect(
      resolveResumePathForUser("auth-1", "auth-1/resume-1.pdf", "/resumes/auth-1/resume-1.pdf")
    ).toEqual({ ok: true, path: "auth-1/resume-1.pdf", source: "body" });
    expect(
      resolveResumePathForUser("auth-1", "", "resumes/auth-1/resume-2.pdf")
    ).toEqual({ ok: true, path: "auth-1/resume-2.pdf", source: "body" });
    // Normalisation never widens ownership to another user.
    expect(
      resolveResumePathForUser("auth-1", "auth-1/resume-1.pdf", "/resumes/auth-2/resume-1.pdf")
    ).toEqual({ ok: false, status: 403, code: "resume_path_mismatch" });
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
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "meta-llama/llama-4-scout-17b-16e-instruct",
    ]);
    expect(buildModelChain("OpenAI")).toEqual(["gpt-4o-mini"]);
    expect(buildModelChain("Cerebras")).toEqual(["gpt-oss-120b"]);
  });

  it("orders Groq first, Cerebras backup second, only with keys present", () => {
    const all = { hasGroqKey: true, hasCerebrasKey: true, hasOpenAiKey: true };
    expect(orderAiProviders(all)).toEqual(["Groq", "Cerebras", "OpenAI"]);
    // No Cerebras key: no backup, no spend, Groq behaviour unchanged.
    expect(orderAiProviders({ ...all, hasCerebrasKey: false })).toEqual(["Groq", "OpenAI"]);
    expect(orderAiProviders({ hasGroqKey: true, hasCerebrasKey: false, hasOpenAiKey: false })).toEqual(["Groq"]);
    // Cerebras alone works when Groq key is missing.
    expect(orderAiProviders({ hasGroqKey: false, hasCerebrasKey: true, hasOpenAiKey: false })).toEqual(["Cerebras"]);
    expect(orderAiProviders({ hasGroqKey: false, hasCerebrasKey: false, hasOpenAiKey: false })).toEqual([]);
    // Explicit pins.
    expect(orderAiProviders({ ...all, explicitProvider: "groq" })).toEqual(["Groq", "Cerebras"]);
    expect(orderAiProviders({ ...all, explicitProvider: "cerebras" })).toEqual(["Cerebras"]);
    expect(orderAiProviders({ ...all, explicitProvider: "openai" })).toEqual(["OpenAI"]);
    expect(orderAiProviders({ ...all, hasCerebrasKey: false, explicitProvider: "cerebras" })).toEqual([]);
  });

  it("puts an env model override first in the chain without duplicates", () => {
    expect(buildModelChain("Groq", "meta-llama/llama-4-scout-17b-16e-instruct")).toEqual([
      "meta-llama/llama-4-scout-17b-16e-instruct",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
    ]);
    expect(buildModelChain("Groq", "custom-model-x")).toEqual([
      "custom-model-x",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "meta-llama/llama-4-scout-17b-16e-instruct",
    ]);
    expect(buildModelChain("Groq", "  ")).toEqual([
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "meta-llama/llama-4-scout-17b-16e-instruct",
    ]);
    expect(buildModelChain("Groq", null)).toEqual([
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "meta-llama/llama-4-scout-17b-16e-instruct",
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
      buildModelChain("Groq", "meta-llama/llama-4-scout-17b-16e-instruct"),
      async (model): Promise<ModelAttemptOutcome<string>> => {
        tried.push(model);
        if (model === "meta-llama/llama-4-scout-17b-16e-instruct") {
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
      model: "openai/gpt-oss-120b",
      attempts: 2,
    });
    expect(tried).toEqual([
      "meta-llama/llama-4-scout-17b-16e-instruct",
      "openai/gpt-oss-120b",
    ]);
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
      attempts: 3,
      providerStatus: 404,
      model: "meta-llama/llama-4-scout-17b-16e-instruct",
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
      model: "openai/gpt-oss-120b",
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
      model: "openai/gpt-oss-120b",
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

  it("builds the profile update payload from whitelisted columns only (no current_role, no role)", () => {
    // profiles has no current_role column and `role` is the account
    // type — neither may ever be written by the AI save.
    expect(
      buildProfileUpdatePayload({
        bio: "I am a barista with three years of cafe experience.",
        current_role: "Barista",
        currentRole: "Barista",
        role: "job_seeker",
        skills: ["Customer Service"],
        experience_level: "mid",
      })
    ).toEqual({ bio: "I am a barista with three years of cafe experience." });

    // An empty bio is dropped so a failed generation cannot blank a bio.
    expect(buildProfileUpdatePayload({ bio: "   ", current_role: "Barista" })).toEqual({});
    expect(buildProfileUpdatePayload({})).toEqual({});
  });

  it("sanitises current_role into a short job title or empty string", () => {
    expect(sanitizeCurrentRole("  Retail   Sales Associate ")).toBe("Retail Sales Associate");
    expect(sanitizeCurrentRole("Barista")).toBe("Barista");
    expect(sanitizeCurrentRole("")).toBe("");
    expect(sanitizeCurrentRole(undefined)).toBe("");
    expect(sanitizeCurrentRole("jane@example.com")).toBe("");
    expect(sanitizeCurrentRole("+31 6 12345678")).toBe("");
    expect(sanitizeCurrentRole("Work History")).toBe("");
    expect(sanitizeCurrentRole("x".repeat(120))).toBe("");
  });

  it("extracts the missing column from a PGRST204 error only", () => {
    expect(
      extractMissingColumn({
        code: "PGRST204",
        message: "Could not find the 'current_role' column of 'profiles' in the schema cache",
      })
    ).toBe("current_role");
    expect(
      extractMissingColumn({ code: "PGRST204", message: "Could not find the 'bio' column of 'profiles' in the schema cache" })
    ).toBe("bio");
    expect(extractMissingColumn({ code: "23505", message: "duplicate key value" })).toBeNull();
    expect(extractMissingColumn({ message: "network error" })).toBeNull();
    expect(extractMissingColumn(null)).toBeNull();
  });

  it("drops a missing column on PGRST204 and retries so the bio still saves", async () => {
    const attempts: Array<Record<string, unknown>> = [];
    const dropped: string[] = [];
    const outcome = await updateProfileWithColumnFallback(
      { bio: "I am a barista.", current_role: "Barista" },
      async (payload) => {
        attempts.push(payload);
        if ("current_role" in payload) {
          return {
            error: {
              code: "PGRST204",
              message: "Could not find the 'current_role' column of 'profiles' in the schema cache",
            },
          };
        }
        return { error: null };
      },
      (column) => dropped.push(column)
    );

    expect(outcome).toEqual({ saved: true, droppedColumns: ["current_role"], reason: "saved" });
    expect(dropped).toEqual(["current_role"]);
    expect(attempts).toEqual([
      { bio: "I am a barista.", current_role: "Barista" },
      { bio: "I am a barista." },
    ]);
  });

  it("does not retry non-PGRST204 update errors and never throws", async () => {
    let calls = 0;
    const outcome = await updateProfileWithColumnFallback({ bio: "I am a barista." }, async () => {
      calls++;
      return { error: { code: "42501", message: "permission denied" } };
    });
    expect(calls).toBe(1);
    expect(outcome).toEqual({ saved: false, droppedColumns: [], reason: "update_error" });
  });

  it("reports empty_payload when the only column is dropped as missing", async () => {
    const outcome = await updateProfileWithColumnFallback({ bio: "I am a barista." }, async () => ({
      error: {
        code: "PGRST204",
        message: "Could not find the 'bio' column of 'profiles' in the schema cache",
      },
    }));
    expect(outcome).toEqual({ saved: false, droppedColumns: ["bio"], reason: "empty_payload" });
  });

  it("never lets experience_level or current_role into the profile payload (v14 regression)", () => {
    // The v14 deployed function wrote experience_level to profiles and
    // returned a bare HTTP 500 after a successful AI call. profiles
    // has neither column (live schema verified 2026-12-18), so both
    // fields are response-only and the whitelist must strip them even
    // when handed in as candidate fields.
    const payload = buildProfileUpdatePayload({
      bio: "I am a barista with three years of cafe experience.",
      experience_level: "Mid level",
      experienceLevel: "Mid level",
      current_role: "Barista",
      currentRole: "Barista",
    });
    expect(payload).toEqual({ bio: "I am a barista with three years of cafe experience." });
    expect(payload).not.toHaveProperty("experience_level");
    expect(payload).not.toHaveProperty("current_role");
  });

  it("sanitises experience_level to a known level or empty string", () => {
    expect(sanitizeExperienceLevel("Mid level")).toBe("Mid level");
    expect(sanitizeExperienceLevel("  senior ")).toBe("Senior");
    expect(sanitizeExperienceLevel("ENTRY LEVEL")).toBe("Entry level");
    expect(sanitizeExperienceLevel("Executive")).toBe("Executive");
    expect(sanitizeExperienceLevel("")).toBe("");
    expect(sanitizeExperienceLevel(undefined)).toBe("");
    expect(sanitizeExperienceLevel("guru")).toBe("");
    expect(sanitizeExperienceLevel(5)).toBe("");
  });

  it("drops experience_level on PGRST204 and still saves the bio", async () => {
    // Defence in depth: even if a payload somehow carried the
    // non-existent column, the fallback drops it and the bio saves —
    // the save can never surface as a 500.
    const outcome = await updateProfileWithColumnFallback(
      { bio: "I am a barista.", experience_level: "Mid level" },
      async (payload) => {
        if ("experience_level" in payload) {
          return {
            error: {
              code: "PGRST204",
              message:
                "Could not find the 'experience_level' column of 'profiles' in the schema cache",
            },
          };
        }
        return { error: null };
      }
    );
    expect(outcome).toEqual({ saved: true, droppedColumns: ["experience_level"], reason: "saved" });
  });

  it("converts a thrown update error into a non-fatal outcome (never rejects)", async () => {
    // A runUpdate that throws (network/client exception) must resolve
    // as update_error so the caller still returns HTTP 200 with the
    // bio and profileSaved:false.
    const outcome = await updateProfileWithColumnFallback({ bio: "I am a barista." }, async () => {
      throw new Error("fetch failed");
    });
    expect(outcome).toEqual({ saved: false, droppedColumns: [], reason: "update_error" });
  });

  it("converts a thrown experiences insert error into insert_error (never rejects)", async () => {
    const outcome = await insertExperiencesWithColumnFallback(
      [
        {
          user_id: "u1",
          title: "Barista",
          company: "Cafe Central",
          start_date: "2023-04",
          end_date: null,
          is_current: true,
          category: "Hospitality",
        },
      ],
      async () => {
        throw new Error("fetch failed");
      }
    );
    expect(outcome).toEqual({
      saved: false,
      inserted: 0,
      droppedColumns: [],
      reason: "insert_error",
      errorCode: "thrown",
      errorMessage: "fetch failed",
    });
  });

  it("never overwrites an existing bio on any upload (fill only empty areas)", () => {
    // Any present bio — AI-written or hand-edited — is protected.
    expect(resolveBioSaveAction({ id: "p1", bio: "Existing bio.", bio_user_edited: false })).toBe(
      "protected"
    );
    expect(resolveBioSaveAction({ id: "p1", bio: "My words.", bio_user_edited: true })).toBe(
      "protected"
    );
    expect(resolveBioSaveAction({ id: "p1", bio: "  ", bio_user_edited: false })).toBe("save");
    expect(resolveBioSaveAction({ id: "p1", bio: "", bio_user_edited: false })).toBe("save");
    expect(resolveBioSaveAction({ id: "p1", bio: null, bio_user_edited: null })).toBe("save");
    expect(resolveBioSaveAction(null)).toBe("no_profile");
    expect(resolveBioSaveAction({ bio_user_edited: false })).toBe("no_profile");
  });

  it("rejects calls with no identity at all", () => {
    expect(
      resolveAnalyzeIdentity({ verifiedUserId: null, jwtSubject: "", bodyUserId: undefined })
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
    expect(
      resolveAnalyzeIdentity({ verifiedUserId: "", jwtSubject: "", bodyUserId: "" })
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
    expect(
      resolveAnalyzeIdentity({ verifiedUserId: null, jwtSubject: null, bodyUserId: 42 })
    ).toEqual({ ok: false, status: 401, code: "unauthorized" });
  });

  it("normalises experience dates to the client's YYYY-MM format", () => {
    expect(normalizeExperienceDate("2023-04")).toBe("2023-04");
    expect(normalizeExperienceDate("2023-04-15")).toBe("2023-04");
    expect(normalizeExperienceDate("4/2023")).toBe("2023-04");
    expect(normalizeExperienceDate("April 2023")).toBe("2023-04");
    expect(normalizeExperienceDate("Sep 2021")).toBe("2021-09");
    expect(normalizeExperienceDate("2023")).toBe("2023");
    expect(normalizeExperienceDate(2023)).toBe("2023");
    expect(normalizeExperienceDate("1800")).toBe("");
    expect(normalizeExperienceDate("2023-13")).toBe("");
    expect(normalizeExperienceDate("present")).toBe("");
    expect(normalizeExperienceDate(null)).toBe("");
  });

  it("sanitises AI experiences into insertable entries", () => {
    const cleaned = sanitizeCvExperiences([
      {
        title: "Barista",
        company: "Cafe Central",
        start_date: "April 2023",
        end_date: null,
        is_current: true,
        category: "hospitality",
        description: "Serve guests and prepare coffee drinks.",
        location: "Amsterdam",
      },
      {
        title: "Sales Assistant",
        company: "",
        start_date: "2021-01",
        end_date: "Present",
        category: "Nonsense Category",
        description: "Call me at +31 6 1234 5678",
      },
      { title: "No Dates Role", company: "Somewhere", start_date: "" },
      { title: "Barista", company: "Cafe Central", start_date: "2023-04" },
      "not an object",
    ]);
    expect(cleaned).toHaveLength(2);
    expect(cleaned[0]).toEqual({
      title: "Barista",
      company: "Cafe Central",
      startDate: "2023-04",
      endDate: null,
      isCurrent: true,
      category: "Hospitality",
    });
    expect(cleaned[1].company).toBe("Unknown employer");
    expect(cleaned[1].isCurrent).toBe(true);
    expect(cleaned[1].endDate).toBeNull();
    // Unmatched category -> null, so the insert omits it and the
    // NOT NULL column default applies (never sent as null).
    expect(cleaned[1].category).toBeNull();
    expect(sanitizeCvExperiences(undefined)).toEqual([]);
    expect(sanitizeCvExperiences("nope")).toEqual([]);
  });

  it("builds experiences insert rows with real columns and dedupes against existing rows", () => {
    const userId = "user-1";
    const existing = new Set([
      experienceDedupeKey(userId, "barista", "cafe central", "2023-04"),
    ]);
    const rows = buildExperienceInsertRows(
      userId,
      [
        {
          title: "Barista",
          company: "Cafe Central",
          startDate: "2023-04",
          endDate: null,
          isCurrent: true,
          category: "Hospitality",
        },
        {
          title: "Waiter",
          company: "Bistro Nine",
          startDate: "2020",
          endDate: "2023-03",
          isCurrent: false,
          category: null,
        },
      ],
      existing
    );
    expect(rows).toHaveLength(1);
    // Verified live columns ONLY: no description/sort_order/location,
    // and category omitted (not null) so the table default applies.
    expect(rows[0]).toEqual({
      user_id: "user-1",
      title: "Waiter",
      company: "Bistro Nine",
      start_date: "2020",
      end_date: "2023-03",
      is_current: false,
    });
    expect(rows[0]).not.toHaveProperty("category");
  });

  it("drops a missing experiences column (PGRST204) and retries the insert", async () => {
    const batches: Array<Array<Record<string, unknown>>> = [];
    const outcome = await insertExperiencesWithColumnFallback(
      [
        {
          user_id: "user-1",
          title: "Barista",
          company: "Cafe Central",
          start_date: "2023-04",
          end_date: null,
          is_current: true,
          category: "Hospitality",
        },
      ],
      async (batch) => {
        batches.push(batch);
        if (batches.length === 1) {
          return {
            error: {
              code: "PGRST204",
              message:
                "Could not find the 'category' column of 'experiences' in the schema cache",
            },
          };
        }
        return { error: null };
      }
    );
    expect(outcome).toEqual({
      saved: true,
      inserted: 1,
      droppedColumns: ["category"],
      reason: "saved",
    });
    expect(batches).toHaveLength(2);
    expect(batches[1][0]).not.toHaveProperty("category");
    expect(batches[1][0].title).toBe("Barista");
  });

  it("reports insert_error without retrying on a non-column failure, and no_new for zero rows", async () => {
    let calls = 0;
    const failed = await insertExperiencesWithColumnFallback(
      [
        {
          user_id: "user-1",
          title: "Barista",
          company: "Cafe Central",
          start_date: "2023-04",
          end_date: null,
          is_current: true,
          category: "Hospitality",
        },
      ],
      async () => {
        calls++;
        return { error: { code: "42501", message: "permission denied" } };
      }
    );
    expect(calls).toBe(1);
    expect(failed).toEqual({
      saved: false,
      inserted: 0,
      droppedColumns: [],
      reason: "insert_error",
      errorCode: "42501",
      errorMessage: "permission denied",
    });

    const none = await insertExperiencesWithColumnFallback([], async () => ({ error: null }));
    expect(none).toEqual({ saved: true, inserted: 0, droppedColumns: [], reason: "no_new" });
  });

  it("runPostAiSaves returns HTTP 200 with the bio when the experiences insert hits PGRST204 then succeeds", async () => {
    const rows = buildExperienceInsertRows(
      "user-1",
      [
        {
          title: "Barista",
          company: "Cafe Central",
          startDate: "2023-04",
          endDate: null,
          isCurrent: true,
          category: "Hospitality",
        },
      ],
      new Set()
    );
    let calls = 0;
    const result = await runPostAiSaves(
      {
        bio: "I am a barista with three years of cafe experience in Amsterdam.",
        skills: ["Customer Service"],
        currentRole: "Barista",
        experienceLevel: "Mid level",
      },
      {
        saveProfile: async () => ({ saved: true, bioProtected: false, droppedColumns: [] }),
        saveExperiences: async () => {
          const outcome = await insertExperiencesWithColumnFallback(rows, async () => {
            calls++;
            if (calls === 1) {
              return {
                error: {
                  code: "PGRST204",
                  message:
                    "Could not find the 'category' column of 'experiences' in the schema cache",
                },
              };
            }
            return { error: null };
          });
          return { saved: outcome.saved, inserted: outcome.inserted };
        },
      }
    );
    expect(result.status).toBe(200);
    expect(result.body.bio).toContain("barista");
    expect(result.body.bioSource).toBe("ai");
    expect(result.body.experiencesSaved).toBe(true);
    expect(result.body.experiencesInserted).toBe(1);
  });

  it("runPostAiSaves returns HTTP 200 with the bio when the experiences insert throws", async () => {
    const result = await runPostAiSaves(
      {
        bio: "I am a barista with three years of cafe experience in Amsterdam.",
        skills: ["Customer Service"],
        currentRole: "Barista",
        experienceLevel: "Mid level",
      },
      {
        saveProfile: async () => ({ saved: true, bioProtected: false, droppedColumns: [] }),
        saveExperiences: async () => {
          throw new Error("fetch failed");
        },
      }
    );
    expect(result.status).toBe(200);
    expect(result.body.bio).toContain("barista");
    expect(result.body.experiencesSaved).toBe(false);
    expect(result.body.experiencesInserted).toBe(0);
    expect(result.body.profileSaved).toBe(true);
  });

  it("runPostAiSaves returns HTTP 200 with the bio when the profile save throws", async () => {
    const result = await runPostAiSaves(
      {
        bio: "I am a barista with three years of cafe experience in Amsterdam.",
        skills: [],
        currentRole: "",
        experienceLevel: "",
      },
      {
        saveProfile: async () => {
          throw new Error("db down");
        },
        saveExperiences: async () => ({ saved: true, inserted: 2 }),
      }
    );
    expect(result.status).toBe(200);
    expect(result.body.bio).toContain("barista");
    expect(result.body.profileSaved).toBe(false);
    expect(result.body.experiencesSaved).toBe(true);
  });
});

describe("CV auto-fill partial acceptance (2026-12-21)", () => {
  const exp = {
    title: "Barista and Shift Lead",
    company: "Koffiehuis De Zon",
    startDate: "2022-03",
    endDate: null,
    isCurrent: true,
    category: "Hospitality",
  };
  const bioOnly: CvAiResult = {
    ...EMPTY_CV_AI_RESULT,
    bio: "I am a barista and shift lead with eight years of cafe experience.",
    skills: ["Espresso Preparation", "Cash Handling", "Staff Training"],
    languages: ["Dutch", "English", "German"],
    city: "Utrecht",
    country: "Netherlands",
  };

  it("retries once on the same model when experiences are empty, then accepts", () => {
    const first = classifyCvAiAttempt(bioOnly, "", 1);
    expect(first.action).toBe("retry");
    if (first.action === "retry") expect(first.feedback).toContain("experiences");
    expect(classifyCvAiAttempt(bioOnly, "", 2)).toEqual({ action: "accept" });
  });

  it("accepts immediately when bio and experiences are present", () => {
    expect(
      classifyCvAiAttempt({ ...bioOnly, experiences: [exp] }, "", 1)
    ).toEqual({ action: "accept" });
  });

  it("keeps usable skills and experiences when the bio fails, after one retry", () => {
    const noBio: CvAiResult = { ...bioOnly, bio: "", experiences: [exp] };
    expect(classifyCvAiAttempt(noBio, "the bio was empty", 1).action).toBe("retry");
    expect(classifyCvAiAttempt(noBio, "the bio was empty", 2)).toEqual({ action: "accept" });
  });

  it("rejects only when nothing is usable", () => {
    expect(cvAiResultUsable(EMPTY_CV_AI_RESULT)).toBe(false);
    expect(classifyCvAiAttempt(EMPTY_CV_AI_RESULT, "the bio was empty", 2).action).toBe("reject");
    expect(cvAiResultUsable(bioOnly)).toBe(true);
  });

  it("merges partial results without losing earlier fields", () => {
    const merged = mergeCvAiResults(bioOnly, {
      ...EMPTY_CV_AI_RESULT,
      experiences: [exp],
      languages: ["English", "French"],
      skills: ["Latte Art"],
    });
    expect(merged.bio).toBe(bioOnly.bio);
    expect(merged.experiences).toHaveLength(1);
    expect(merged.languages).toEqual(["Dutch", "English", "German", "French"]);
    expect(merged.skills).toContain("Latte Art");
    expect(merged.city).toBe("Utrecht");
  });

  it("unions skills on canonical keys so a reworded retry adds no duplicate", () => {
    const merged = mergeCvAiResults(
      { ...EMPTY_CV_AI_RESULT, skills: ["Team Management", "Retail Operations"] },
      {
        ...EMPTY_CV_AI_RESULT,
        skills: ["Team Leadership", "Retail Operations Management", "Sales"],
      }
    );
    expect(merged.skills).toEqual(["Team Management", "Retail Operations", "Sales"]);
  });

  it("sanitises languages and places", () => {
    expect(sanitizeCvLanguages(["Dutch (native)", "english", "English", "x@y.com", 42, "German"])).toEqual([
      "Dutch",
      "English",
      "German",
    ]);
    expect(sanitizeCvPlace(" Utrecht ")).toBe("Utrecht");
    expect(sanitizeCvPlace("12345")).toBe("");
    expect(sanitizeCvPlace("Netherlands")).toBe("Netherlands");
  });

  it("builds profile save fields only for areas not already done", () => {
    const empty = buildAiProfileSaveFields(
      { id: "p1", bio: "", bio_user_edited: false, languages: [], location: "" },
      { ...bioOnly, experiences: [exp] }
    );
    expect(empty.bio).toBe(bioOnly.bio);
    expect(empty.languages).toEqual(["Dutch", "English", "German"]);
    expect(empty.location).toBe("Utrecht, Netherlands");

    // Muhammad's rule (2026-12-21): a real bio and a set location
    // are never overwritten, but missing languages are added.
    const filled = buildAiProfileSaveFields(
      { id: "p1", bio: "Mine", bio_user_edited: true, languages: ["Spanish"], location: "Amsterdam, Netherlands" },
      { ...bioOnly, experiences: [exp] }
    );
    expect(filled).toEqual({ languages: ["Spanish", "Dutch", "English", "German"] });

    const complete = buildAiProfileSaveFields(
      { id: "p1", bio: "Mine", bio_user_edited: true, languages: ["Dutch", "English", "German"], location: "Amsterdam, Netherlands" },
      { ...bioOnly, experiences: [exp] }
    );
    expect(complete).toEqual({});
  });

  it("whitelists languages and location in the profile payload", () => {
    const payload = buildProfileUpdatePayload({
      bio: "I am a barista.",
      languages: ["Dutch"],
      location: "Utrecht, Netherlands",
      current_role: "Barista",
    });
    expect(payload).toEqual({
      bio: "I am a barista.",
      languages: ["Dutch"],
      location: "Utrecht, Netherlands",
    });
  });
});

describe("provider JSON-validation failures retry across the chain (2026-12-25)", () => {
  it("classifies Groq 400 Failed to validate JSON as retryable generation failure", () => {
    expect(isProviderJsonValidationError(400, '{"error":{"message":"Failed to validate JSON. Please adjust your prompt."}}')).toBe(true);
    expect(isProviderJsonValidationError(400, "json_validate_failed")).toBe(true);
  });
  it("does not mask auth, quota or model errors", () => {
    expect(isProviderJsonValidationError(401, "Failed to validate JSON")).toBe(false);
    expect(isProviderJsonValidationError(429, "rate_limit")).toBe(false);
    expect(isProviderJsonValidationError(404, "model_not_found")).toBe(false);
    expect(isProviderJsonValidationError(400, "invalid api key")).toBe(false);
  });
});

describe("canonical experience dedupe (2026-12-25 duplicate roles)", () => {
  it("company city/category variants share one core", () => {
    expect(canonicalCompanyKey("Hotel New York, Rotterdam")).toBe(canonicalCompanyKey("Hotel New York"));
    expect(canonicalCompanyKey("Hotel New York (Hospitality)")).toBe("hotel new york");
    expect(canonicalCompanyKey("Jumbo Supermarkten B.V.")).toBe("jumbo supermarkten");
  });
  it("insert rows skip variants of existing roles and within-batch duplicates", () => {
    const existing = new Set([
      experienceDedupeKey("u1", "Store Supervisor", "Jumbo Supermarkten", "2021-01"),
      experienceYearDedupeKey("u1", "Store Supervisor", "Jumbo Supermarkten", "2021-01"),
    ]);
    const rows = buildExperienceInsertRows("u1", [
      { title: "Store Supervisor", company: "Jumbo Supermarkten, Rotterdam", startDate: "2021", endDate: null, isCurrent: true, category: null },
      { title: "Cashier", company: "Albert Heijn, Haarlem", startDate: "2016-09", endDate: "2018-04", isCurrent: false, category: null },
      { title: "Cashier", company: "Albert Heijn (Retail)", startDate: "2016", endDate: null, isCurrent: false, category: null },
    ], existing);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe("Cashier");
  });
});

describe("Polish city-suffix dedupe in insert rows (2026-12-25)", () => {
  it("skips re-upload variants without trailing city, keeps different jobs", () => {
    const existing = [
      { title: "Waitress and Cashier", company: "Restauracja Stare Miasto Kraków", startDate: "2022-03" },
      { title: "Shop Assistant", company: "Sklep Spożywczy Anna Tarnów", startDate: "2019-06" },
    ];
    const rows = buildExperienceInsertRows("u1", [
      { title: "Waitress and Cashier", company: "Restauracja Stare Miasto", startDate: "2022-03", endDate: null, isCurrent: true, category: null },
      { title: "Shop Assistant", company: "Sklep Spozywczy Anna", startDate: "2019-06", endDate: "2022-02", isCurrent: false, category: null },
      { title: "Shop Assistant", company: "Sklep Spożywczy Maria", startDate: "2019-06", endDate: null, isCurrent: false, category: null },
    ], new Set(), existing);
    expect(rows).toHaveLength(1);
    expect(rows[0].company).toBe("Sklep Spożywczy Maria");
    expect(canonicalCompanyKey("Sklep Spożywczy Anna Tarnów")).toBe("sklep spozywczy anna tarnow");
  });
});
