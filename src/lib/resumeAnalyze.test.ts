import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: { id: "test-user-id" } },
        error: null,
      })),
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: "test-user-id" } } },
        error: null,
      })),
    },
  },
}));
import {
  isGarbledBio,
  parseResumeText,
  repairFragmentedLine,
} from "@/lib/resumeParse";
import { inferSkillsFromResume } from "@/lib/resumeSkillInference";
import { buildProfilePatchFromResume } from "@/lib/applyResumeToProfile";
import type { ProfileData } from "@/lib/profileStore";

const baseProfile = (): ProfileData => ({
  name: "Jane Doe",
  bio: "",
  bioUserEdited: false,
  city: "London",
  country: "United Kingdom",
  companyCity: "",
  companyCountry: "",
  avatarUrl: "",
  companyName: "",
  companyDescription: "",
  companyWebsite: "",
  companyIndustry: "",
  companySize: "",
  companyLogoUrl: "",
  companyLinkedin: "",
  companyTwitter: "",
  companyInstagram: "",
  companyFacebook: "",
  companyTiktok: "",
  companyYoutube: "",
  companyWhatsapp: "",
  introVideoUrl: "",
  resumeUrl: "",
  resumeBlurredUrl: "",
  resumeName: "",
  blurPhoneOnCv: true,
  languages: [],
  availability: "",
  availabilityDate: "",
  skills: [],
  education: [],
  certificates: [],
});

describe("repairFragmentedLine", () => {
  it("joins spaced-out PDF characters", () => {
    const line = "M d M o n i r H o s s a i n";
    expect(repairFragmentedLine(line)).toBe("Md Monir Hossain");
  });
});

describe("isGarbledBio", () => {
  it("flags contact-heavy header text", () => {
    expect(
      isGarbledBio(
        "Md Monir Hossain monirrazib13430@gmail.com Mobile: +48787997863 WORK HISTORY SKILLS"
      )
    ).toBe(true);
  });
});

describe("parseResumeText bio", () => {
  it("does not use the CV header as About when no summary section exists", () => {
    const text = [
      "Md Monir Hossain",
      "monirrazib13430@gmail.com",
      "Oliwkowa 22, Lublin, Poland",
      "Mobile: +48787997863",
      "WORK HISTORY",
      "Restaurant Manager",
      "Food Place | 2020 - Present",
    ].join("\n");

    const parsed = parseResumeText(text);
    expect(parsed.bio).toBeUndefined();
  });
});

describe("inferSkillsFromResume", () => {
  it("infers hospitality skills from work history", () => {
    const parsed = parseResumeText(
      [
        "Jane Smith",
        "Experience",
        "Restaurant Manager",
        "Bistro Central | 2018 - Present",
      ].join("\n")
    );

    const skills = inferSkillsFromResume("", parsed);
    expect(skills).toContain("Customer Service");
    expect(skills).toContain("Team Management");
  });
});

describe("buildProfilePatchFromResume AI bio", () => {
  it("applies AI bio to an empty profile", () => {
    const patch = buildProfilePatchFromResume(baseProfile(), {
      skills: [],
      experiences: [],
    }, {
      aiBio:
        "I'm an experienced hospitality professional with a strong background in restaurant operations, team leadership, and guest service.",
    });

    expect(patch.bio).toContain("I'm an experienced");
  });

  it("replaces a garbled existing bio on first upload", () => {
    const profile = {
      ...baseProfile(),
      bio: "M d M o n i r monirrazib13430@gmail.com WORK HISTORY SKILLS",
    };
    const patch = buildProfilePatchFromResume(profile, { skills: [], experiences: [] }, {
      aiBio: "I'm a polished professional with hands-on experience.",
    });
    expect(patch.bio).toBe("I'm a polished professional with hands-on experience.");
  });
});

vi.mock("@/lib/profileStore", () => ({
  useProfileStore: {
    getState: () => ({
      profile: {
        resumeUrl:
          "https://qubhkwpuqkmezvvphsvw.supabase.co/storage/v1/object/public/resumes/test-user-id/resume-1797583629432.pdf",
      },
    }),
  },
}));

import {
  resumeBioMessage,
  analyzeResumeWithAi,
  analyzeStoredResumeWithAi,
  mapServerErrorCode,
} from "@/lib/resumeAnalyze";
import { supabase } from "@/integrations/supabase/client";
import { bioLooksCopiedFromCv } from "@/lib/resumeSkillFilter";
import { readFileSync } from "node:fs";

const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

const GOOD_BIO =
  "I have spent three years welcoming guests in busy cafes, preparing coffee orders quickly and keeping service friendly during the morning rush every day.";
const CV_TEXT =
  "Jane Smith. Experience: Barista at Cafe Central 2021-2024. Prepared espresso drinks, served customers, handled the till and trained new staff members.";

describe("Step 1.1 reliable AI bio generation", () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it("retries once and succeeds on the second attempt", async () => {
    invokeMock
      .mockResolvedValueOnce({ data: null, error: { message: "network blip" } })
      .mockResolvedValueOnce({
        data: { bio: GOOD_BIO, skills: ["Customer Service", "Barista Skills", "Teamwork"] },
        error: null,
      });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });
    expect(invokeMock).toHaveBeenCalledTimes(2);
    expect(result.source).toBe("ai");
    expect(result.bio).toBe(GOOD_BIO);
  });

  it("does not retry on quota errors", async () => {
    invokeMock.mockResolvedValue({
      data: { error: "quota exceeded", code: "provider_quota" },
      error: null,
    });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(result.source).toBe("fallback");
    expect(result.errorCode).toBe("quota");
    expect(result.bio).toBe("");
  });

  it("keeps a good bio even when the AI returns fewer than 3 skills", async () => {
    invokeMock.mockResolvedValue({
      data: { bio: GOOD_BIO, skills: ["Customer Service"] },
      error: null,
    });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });
    expect(result.source).toBe("ai");
    expect(result.bio).toBe(GOOD_BIO);
    expect(result.skills.length).toBeGreaterThanOrEqual(1);
  });

  it("fallback order: summary is never pasted after AI fails, composed or empty", async () => {
    invokeMock.mockResolvedValue({ data: null, error: { message: "down" } });
    const ai = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });
    expect(ai.source).toBe("fallback");
    expect(ai.bio).toBe("");

    const summary =
      "Experienced barista with three years in busy Amsterdam cafes. Known for friendly service and fast, accurate orders during peak hours.";
    const withSummary = buildProfilePatchFromResume(baseProfile(), {
      skills: ["Customer Service", "Cash Handling"],
      experiences: [{ title: "Barista", company: "Cafe Lumen", startDate: "2021-01", endDate: null, isCurrent: true, category: "Hospitality" }],
      bio: summary,
    });
    expect(withSummary.bio).toBeTruthy();
    expect(withSummary.bio).not.toContain("Experienced barista");

    const withoutSummary = buildProfilePatchFromResume(baseProfile(), {
      skills: [],
      experiences: [],
    });
    expect(withoutSummary.bio).toBeUndefined();
  });

  it("copied-text guard blocks verbatim CV runs but allows shared vocabulary", () => {
    const copied =
      "I prepared espresso drinks, served customers, handled the till and trained new staff members during my time there every week.";
    expect(bioLooksCopiedFromCv(copied, CV_TEXT)).toBe(true);
    expect(bioLooksCopiedFromCv(GOOD_BIO, CV_TEXT)).toBe(false);
  });

  it("edge-function prompt forbids copying the CV summary wording", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    expect(fn).toContain("do NOT copy or closely rephrase its wording");
    expect(fn).toContain("2–3 complete sentences");
    expect(fn).toContain("Never invent facts");
  });

  it("sends the signed-in user's id in the analyze-resume payload", async () => {
    invokeMock.mockResolvedValue({
      data: { bio: GOOD_BIO, skills: ["Customer Service", "Teamwork", "Barista Skills"] },
      error: null,
    });

    await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });

    expect(invokeMock).toHaveBeenCalledWith(
      "analyze-resume",
      expect.objectContaining({
        body: expect.objectContaining({ userId: "test-user-id", text: CV_TEXT }),
      })
    );
  });

  it("sends the stored CV's resumes-bucket path as resumePath", async () => {
    invokeMock.mockResolvedValue({
      data: { bio: GOOD_BIO, skills: ["Customer Service", "Teamwork", "Barista Skills"] },
      error: null,
    });

    await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });

    expect(invokeMock).toHaveBeenCalledWith(
      "analyze-resume",
      expect.objectContaining({
        body: expect.objectContaining({
          resumePath: "test-user-id/resume-1797583629432.pdf",
        }),
      })
    );
  });

  it("does not call the edge function when there is no signed-in user", async () => {
    const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;
    const getSessionMock = supabase.auth.getSession as unknown as ReturnType<typeof vi.fn>;
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    getSessionMock.mockResolvedValueOnce({ data: { session: null }, error: null });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });

    expect(invokeMock).not.toHaveBeenCalled();
    expect(result.source).toBe("fallback");
    expect(result.errorCode).toBe("auth");
  });

  it("falls back to the local session user when getUser fails right after sign-up", async () => {
    const getUserMock = supabase.auth.getUser as unknown as ReturnType<typeof vi.fn>;
    getUserMock.mockRejectedValueOnce(new Error("network blip"));
    invokeMock.mockResolvedValue({
      data: { bio: GOOD_BIO, skills: ["Customer Service", "Teamwork", "Barista Skills"] },
      error: null,
    });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });

    expect(result.source).toBe("ai");
    expect(invokeMock).toHaveBeenCalledWith(
      "analyze-resume",
      expect.objectContaining({
        body: expect.objectContaining({ userId: "test-user-id", text: CV_TEXT }),
      })
    );
  });

  it("maps structured server codes instead of collapsing into unknown", () => {
    expect(mapServerErrorCode("provider_error", "boom")).toBe("provider");
    expect(mapServerErrorCode("provider_auth", "bad key")).toBe("provider");
    expect(mapServerErrorCode("provider_quota")).toBe("quota");
    expect(mapServerErrorCode("bio_rejected")).toBe("rejected");
    expect(mapServerErrorCode("text_too_short")).toBe("rejected");
    expect(mapServerErrorCode("unauthorized")).toBe("auth");
    expect(mapServerErrorCode("no_cv")).toBe("no_cv");
    expect(mapServerErrorCode("resume_path_mismatch")).toBe("auth");
    expect(mapServerErrorCode(undefined, "quota exceeded 429")).toBe("quota");
  });

  it("surfaces provider failures as a specific provider error, not generic unknown", async () => {
    invokeMock.mockResolvedValue({
      data: { error: "model not found", code: "provider_error", providerStatus: 400 },
      error: null,
    });

    const result = await analyzeResumeWithAi(CV_TEXT, { skills: [], experiences: [] });

    expect(result.source).toBe("fallback");
    expect(result.errorCode).toBe("provider");
    expect(result.bioSource).toBe("none");
    // No bio produced: neutral guidance, no error framing.
    expect(
      resumeBioMessage({
        bioSource: result.bioSource,
        bioFilled: false,
        errorCode: result.errorCode,
        parts: ["8 skills"],
      })
    ).toEqual({
      tone: "success",
      message: "CV saved (8 skills). Add your About in Edit Profile.",
    });
  });

  it("edge function logs provider failures and falls back to a known-good model", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    expect(fn).toContain("provider rejected request");
    expect(fn).toContain("providerStatus");
    expect(fn).toContain("provider_auth");
    expect(fn).toContain("openai/gpt-oss-120b");
    expect(fn).not.toContain("llama-3.1-8b-instant");
    expect(fn).toContain('code: "resume_unreadable"');
  });

  it("edge function tries a Groq model chain and falls through on model_not_found", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // Chain order: current reasoning model first, then its smaller
    // sibling, then a current Llama; env override (GROQ_MODEL) goes
    // first when set. The retired models must be gone entirely.
    expect(fn).toContain('"openai/gpt-oss-120b"');
    expect(fn).toContain('"openai/gpt-oss-20b"');
    expect(fn).toContain('"meta-llama/llama-4-scout-17b-16e-instruct"');
    expect(fn).not.toContain("llama-3.1-8b-instant");
    expect(fn).not.toContain("llama-3.3-70b-versatile");
    expect(fn).toContain('buildModelChain("Groq", Deno.env.get("GROQ_MODEL")');
    expect(fn).toContain("runModelChain<CvAiResult>");
    expect(fn).toContain("currentRole: string;");
    // Groq reports a missing model as HTTP 404 model_not_found — the old
    // 400-only check never fell back. Both must count now.
    expect(fn).toContain("isModelUnavailableError(res.status, errBody)");
    expect(fn).toContain("status !== 404 && status !== 400");
    expect(fn).toContain("model_not_found");
    expect(fn).toContain('kind: "model_unavailable"');
    // Every attempt is logged with provider, model, status and code, and
    // the 502 response carries the attempts count.
    expect(fn).toContain("provider: ai.providerLabel");
    expect(fn).toContain("attempts: failure.attempts");
  });

  it("edge function falls back to Cerebras only when its key exists", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    expect(fn).toContain('Deno.env.get("CEREBRAS_API_KEY")');
    expect(fn).toContain("https://api.cerebras.ai/v1");
    expect(fn).toContain('"gpt-oss-120b"');
    expect(fn).toContain("orderAiProviders({");
    expect(fn).toContain("for (const ai of aiConfigs)");
    expect(fn).toContain("provider failed, trying backup");
  });

  it("edge function resolves the CV from the real storage layout", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // Real layout: profiles.resume_url holds a public URL into the
    // "resumes" bucket; there is no "cvs" bucket and no cv_path column.
    expect(fn).toContain('const RESUME_BUCKET = "resumes"');
    expect(fn).not.toContain('from("cvs")');
    expect(fn).not.toContain("cv_path");
    expect(fn).toContain('.select("resume_url")');
    expect(fn).toContain('.eq("user_id", identity.userId)');
    expect(fn).toContain("resolveResumePathForUser(");
    expect(fn).toContain('code: "no_cv"');
    expect(fn).toContain("No CV found for this user");
    expect(fn).toContain('code: "resume_path_mismatch"');
  });

  it("analyses the stored CV by path when no browser text exists (save-then-analyse)", async () => {
    invokeMock.mockResolvedValue({
      data: { bio: GOOD_BIO, skills: ["Customer Service", "Teamwork", "Barista Skills"] },
      error: null,
    });

    const result = await analyzeStoredResumeWithAi("test-user-id/resume-1797583629432.pdf");

    expect(result.source).toBe("ai");
    expect(result.bio).toBe(GOOD_BIO);
    expect(invokeMock).toHaveBeenCalledWith(
      "analyze-resume",
      expect.objectContaining({
        body: expect.objectContaining({
          userId: "test-user-id",
          text: "",
          resumePath: "test-user-id/resume-1797583629432.pdf",
        }),
      })
    );
  });

  it("edge function analyses sufficient provided text before any profile lookup", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // The text-provided path is decided first; the profiles lookup only
    // runs in the stored-CV fallback, so a missing profile row or empty
    // resume_url during onboarding can never 404 a text-provided call.
    // Scoped to the serve handler: helper definitions above it also
    // reference the profiles table (the post-AI bio save).
    const serveStart = fn.indexOf("Deno.serve");
    const textGate = fn.indexOf("hasSufficientCvText(providedText)", serveStart);
    // The CV-resolution profile lookup (resume_url) is what must stay
    // behind the text gate; the identity token proof earlier in the
    // handler also touches profiles but reads no CV data.
    const profileLookup = fn.indexOf('.select("resume_url")', serveStart);
    expect(textGate).toBeGreaterThan(-1);
    expect(profileLookup).toBeGreaterThan(textGate);
    expect(fn).toContain("MIN_SUFFICIENT_CV_TEXT = 200");
    expect(fn).toContain('diagnostics.cvSource = "text_provided"');
    expect(fn).toContain("resolveCvTextSource({ providedText, storedText })");
  });

  it("edge function looks the profile up by user_id then id and logs diagnostics", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    expect(fn).toContain('.eq("user_id", identity.userId)');
    expect(fn).toContain('.eq("id", identity.userId)');
    expect(fn).toContain("mergeProfileLookupResults(byUserId, byId)");
    // Diagnostics make the next log read conclusive: path taken, lookup
    // outcome + error code, resume_url/path state, provider status.
    expect(fn).toContain('console.log("[analyze-resume] cv resolution", diagnostics)');
    expect(fn).toContain("profileLookup");
    expect(fn).toContain("profileErrorCode");
    expect(fn).toContain("resumeUrlPresent");
    expect(fn).toContain("derivedPathOk");
    expect(fn).toContain("providedTextLength");
    expect(fn).toContain("storedTextLength");
    expect(fn).toContain("provider rejected request");
  });

  it("edge function derives identity from the JWT and never 403s an own-CV request on a body id (2026-12-21 regression)", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    expect(fn).toContain("resolveAnalyzeIdentity({");
    expect(fn).toContain("decodeJwtSubject(bearerToken)");
    expect(fn).toContain("auth.getUser(bearerToken)");
    expect(fn).toContain('console.log("[analyze-resume] identity"');
    expect(fn).toContain("bodyMismatch");
    expect(fn).not.toContain("user_mismatch");
    expect(fn).not.toContain("resolveAnalyzeUserId");
    // The only remaining 403 is another user's resumePath.
    expect(fn).toContain('code: "resume_path_mismatch"');
    expect(fn).toContain("normalizeResumePath");
  });

  it("edge function saves the bio through a whitelisted, PGRST204-resilient update (no current_role write)", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // profiles has no current_role column and `role` is the account
    // type: the update payload is built from a whitelist, and
    // current_role is only returned to the client.
    expect(fn).toContain('PROFILE_AI_UPDATE_COLUMNS = ["bio", "languages", "location"]');
    expect(fn).toContain("buildProfileUpdatePayload(buildAiProfileSaveFields(profile, ai))");
    expect(fn).toContain("currentRole: ai.currentRole");
    expect(fn).not.toMatch(/\.update\(\{[^}]*current_role/);
    expect(fn).not.toMatch(/current_role:\s*chainResult/);
    // A missing column (PGRST204) drops that column and retries, and a
    // failed save never turns a successful AI call into a 500.
    expect(fn).toContain("PGRST204");
    expect(fn).toContain("updateProfileWithColumnFallback");
    expect(fn).toContain("profile save dropped missing column");
    expect(fn).toContain("profile save failed (non-fatal)");
    expect(fn).not.toContain("Could not save profile");
    // Bio protection applies on the save path: a hand-edited bio is
    // returned for client review instead of being overwritten.
    expect(fn).toContain('select("id, bio, bio_user_edited, languages, location")');
    expect(fn).toContain("resolveBioSaveAction(profile)");
    expect(fn).toContain("bioProtected: save.bioProtected");
  });

  it("edge function never writes experience_level to profiles and always returns 200 after AI success (v14 regression)", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // experience_level is sanitised and returned to the client only;
    // profiles has no such column (live schema verified 2026-12-18).
    expect(fn).toContain("sanitizeExperienceLevel(parsed.experience_level)");
    expect(fn).toContain("experienceLevel: ai.experienceLevel");
    expect(fn).not.toMatch(/\.update\(\{[^}]*experience_level/);
    expect(fn).not.toMatch(/experience_level:\s*aiResult/);
    expect(fn).not.toMatch(/\.upsert\(/);
    // The only profiles write is the whitelisted update inside
    // saveGeneratedBio, run through the PGRST204 fallback.
    expect(fn.match(/\.from\("profiles"\)\.update\(/g)).toHaveLength(1);
    expect(fn).toContain("buildProfileUpdatePayload(buildAiProfileSaveFields(profile, ai))");
    // Hard guarantee: after a successful AI parse, both saves are
    // non-fatal (profile first, then experiences in its own try/catch)
    // and the response is HTTP 200 with the full result payload. No
    // raw save error may be returned as a 500.
    expect(fn).toContain("body.profileSaved = save.saved");
    expect(fn).toContain("body.experiencesSaved = experiencesSave.saved");
    expect(fn).toContain("body.experiencesInserted = experiencesSave.inserted");
    expect(fn).not.toContain("Could not save profile");
    // Scope to the success block only (the outer catch's 500 is for
    // pre-AI failures and must stay unreachable after AI success).
    const okBlock = fn.slice(
      fn.indexOf("if (acceptedResult)"),
      fn.indexOf("all attempts failed")
    );
    expect(okBlock).not.toContain("status: 500");
    expect(okBlock).not.toContain("status: 502");
    // Update 10: the 200 body is built first by runPostAiSaves, then
    // saves are attempted — structurally no 500 after AI success.
    expect(okBlock).toContain("runPostAiSaves(aiResult");
    expect(okBlock).toContain("saveGeneratedBio(userClient, identity.userId, aiResult)");
    expect(okBlock).toContain("saveCvExperiences(userClient, identity.userId, aiResult.experiences)");
    expect(okBlock.indexOf("saveGeneratedBio")).toBeLessThan(
      okBlock.indexOf("saveCvExperiences")
    );
    expect(fn).toContain("bioSource");
    // Bio length contract: 40-70 words, hard cap 100, complete sentences.
    expect(fn).toContain("40–70 words and never more than 100 words");
    expect(fn).toContain("words.length > 100");
    expect(fn).not.toContain("words.length > 130");
    // The fallback converts thrown client errors instead of letting
    // them escape as a bare 500.
    expect(fn).toContain('reason: "update_error"');
    expect(fn).toContain('reason: "exception"');
  });

  it("edge function writes CV experiences to the real experiences table, non-fatally", () => {
    const fn = readFileSync("supabase/functions/analyze-resume/index.ts", "utf8");
    // The old deployed code inserted into a non-existent
    // non-existent experiences table and returned a bare 500 after the AI
    // had succeeded. Only the real table may be written now.
    expect(fn).not.toContain("profile_" + "experiences");
    expect(fn).toContain('from("experiences")');
    expect(fn).toContain("saveCvExperiences(");
    expect(fn).toContain("aiResult.experiences");
    expect(fn).toContain("buildExperienceInsertRows(");
    expect(fn).toContain("sanitizeCvExperiences(parsed.experiences)");
    // Dedupe reads existing rows first; nothing is ever deleted.
    expect(fn).toContain('select("title, company, start_date")');
    expect(fn).toContain("experienceDedupeKey(");
    expect(fn).not.toMatch(/from\("experiences"\)\s*\.delete/);
    // Verified live schema only (Update 10): the payload must never
    // carry description/sort_order/location — those columns do not
    // exist. The PGRST204 drop-and-retry stays as belt-and-braces.
    expect(fn).not.toContain("sort_order:");
    expect(fn).not.toContain("row.description");
    expect(fn).not.toContain("row.location");
    expect(fn).toContain("category?: string");
    expect(fn).toContain("insertExperiencesWithColumnFallback");
    expect(fn).toContain("experiences save dropped missing column");
    // The experiences save can never lose the bio: failures are logged
    // and the AI result still returns HTTP 200 with experiencesSaved.
    expect(fn).toContain("experiences save failed (non-fatal)");
    expect(fn).toContain("body.experiencesSaved = experiencesSave.saved");
    expect(fn).toContain("body.experiencesInserted = experiencesSave.inserted");
    // No silent bare 500s: the outer catch logs its cause.
    expect(fn).toContain("unexpected error");
  });

  it("client trusts a server-validated AI bio instead of re-rejecting it", () => {
    const client = readFileSync("src/lib/resumeAnalyze.ts", "utf8");
    // Live retest 2026-12-18: the server generated, validated and saved
    // an AI bio (200, bioUpdated:true), but the client's stricter
    // re-validation rejected it and the CV-summary fallback overwrote
    // the saved AI bio. A payload marked bioSource "ai" must be trusted
    // after basic sanity checks; full client validation is only for
    // legacy payloads without bioSource.
    expect(client).toContain('payload.bioSource === "ai"');
    expect(client).toContain("serverValidated");
    expect(client).toContain("const bioAccepted = serverValidated || isAcceptableAiBio(bio, cvText)");
    expect(client).toContain("if (!bioAccepted && experiences.length === 0 && skills.length < 3)");
  });
});

describe("Update 10 honest bio messaging", () => {
  it("AI bio filled is a success, never an unavailable error", () => {
    expect(
      resumeBioMessage({ bioSource: "ai", bioFilled: true, parts: ["About", "8 skills"] })
    ).toEqual({
      tone: "success",
      message:
        "CV saved (About, 8 skills). We wrote your About from your CV. Tap Edit Profile to make it your own.",
    });
  });

  it("CV-summary fallback filled is neutral, not an error", () => {
    const out = resumeBioMessage({
      bioSource: "composed",
      bioFilled: true,
      errorCode: "provider",
      parts: ["About", "8 skills"],
    });
    expect(out).toEqual({
      tone: "success",
      message:
        "CV saved (About, 8 skills). We wrote your About from your CV. Tap Edit Profile to make it your own.",
    });
    expect(out.message).not.toMatch(/unavailable/i);
  });

  it("AI failure with little filled is honest and points to Replace CV", () => {
    const out = resumeBioMessage({
      bioSource: "none",
      bioFilled: false,
      errorCode: "provider",
      parts: ["contact details hidden in preview"],
      detailsCouldNotFill: true,
    });
    expect(out.tone).toBe("warning");
    expect(out.message).toContain("could not fill your details automatically");
    expect(out.message).toContain("Replace CV");
  });

  it("onboarding locks navigation while the CV is reading", () => {
    const onboarding = readFileSync("src/pages/Onboarding.tsx", "utf8");
    expect(onboarding).toContain("onUploadStart={() => setCvUploading(true)}");
    expect(onboarding).toContain("Reading your CV");
    expect(onboarding).toContain("disabled={cvUploading}");
    expect(onboarding).toContain("Never wipe a CV-filled location");
  });

  it("no bio produced points to Edit Profile without error framing", () => {
    for (const code of ["quota", "unconfigured", "rejected", "network", "provider", "unknown"] as const) {
      const out = resumeBioMessage({
        bioSource: "none",
        bioFilled: false,
        errorCode: code,
        parts: ["8 skills"],
      });
      expect(out).toEqual({
        tone: "success",
        message: "CV saved (8 skills). Add your About in Edit Profile.",
      });
    }
  });

  it("re-upload with an existing About says it was kept", () => {
    expect(
      resumeBioMessage({
        bioSource: "none",
        bioFilled: false,
        hadBioBefore: true,
        parts: ["8 skills"],
      })
    ).toEqual({
      tone: "success",
      message: "CV saved (8 skills). Your About was kept.",
    });
  });

  it("auth and missing-CV keep specific warning guidance", () => {
    expect(
      resumeBioMessage({ bioSource: "none", bioFilled: false, errorCode: "auth", parts: ["8 skills"] })
    ).toEqual({
      tone: "warning",
      message:
        "CV saved (8 skills). Please sign in again to use the AI summary. Add your About in Edit Profile.",
    });
    expect(
      resumeBioMessage({ bioSource: "none", bioFilled: false, errorCode: "no_cv", parts: ["8 skills"] })
        .tone
    ).toBe("warning");
  });

  it("every upload analyses and fills only empty areas (Muhammad's rule, 2026-12-21)", () => {
    const src = readFileSync("src/lib/uploadResumeFile.ts", "utf8");
    // No early return for re-uploads: the fill pipeline (parse,
    // save, analyse, apply) runs on every upload. isCvReupload
    // only drives the honest "CV replaced" wording when nothing
    // new was filled.
    expect(src).toContain("isCvReupload(useProfileStore.getState().profile.resumeUrl)");
    expect(src).not.toContain("if (reupload) {");
    expect(src).toContain("await store.parseResumeFile(file)");
    expect(src).toContain("applyAiResumeResult");
    expect(src).toContain("replacedOnly: !filledAnything");
    expect(src).toContain("CV replaced. Preview copy hides your contact details.");
    // The file save comes before analysis (2026-12-21 sequencing).
    expect(src.indexOf("const save = await saveProfileToDb()")).toBeLessThan(
      src.indexOf("analyzeStoredResumeWithAi(storedPath)")
    );
  });

  it("no regenerate entry point remains in UI or messages", () => {
    const uiSources = [
      readFileSync("src/pages/Onboarding.tsx", "utf8"),
      readFileSync("src/components/EditProfileSheet.tsx", "utf8"),
      readFileSync("src/lib/resumeAnalyze.ts", "utf8"),
      readFileSync("src/lib/uploadResumeFile.ts", "utf8"),
    ].join("\n");
    expect(uiSources).not.toMatch(/Regenerate with AI|regenerateBioWithAi|onRegenerateBio/);
    expect(uiSources).not.toContain("@/lib/regenerateBio");
    expect(uiSources).not.toContain("BioReviewDialog");
    expect(uiSources).not.toContain("resumeAiErrorMessage");
  });
});

describe("CV auto-fill client partial acceptance (2026-12-21)", () => {
  it("keeps AI experiences, languages and location even when the bio is unusable", async () => {
    invokeMock.mockResolvedValue({
      data: {
        bio: "",
        bioSource: "none",
        skills: ["Espresso Preparation", "Cash Handling", "Staff Training"],
        languages: ["Dutch", "English", "German"],
        city: "Utrecht",
        country: "Netherlands",
        experiences: [
          {
            title: "Barista and Shift Lead",
            company: "Koffiehuis De Zon",
            startDate: "2022-03",
            endDate: null,
            isCurrent: true,
            category: "Hospitality",
          },
        ],
      },
      error: null,
    });

    const result = await analyzeResumeWithAi("Barista and Shift Lead - Koffiehuis De Zon, Utrecht, Netherlands. Languages: Dutch, English, German.", { skills: [], experiences: [] });

    expect(result.source).toBe("ai");
    expect(result.bio).toBe("");
    expect(result.bioSource).toBe("none");
    expect(result.experiences).toHaveLength(1);
    expect(result.experiences[0].company).toBe("Koffiehuis De Zon");
    expect(result.languages).toEqual(["Dutch", "English", "German"]);
    expect(result.city).toBe("Utrecht");
    expect(result.country).toBe("Netherlands");
  });

  it("returns AI languages, location and experiences with a good bio", async () => {
    invokeMock.mockResolvedValue({
      data: {
        bio: GOOD_BIO,
        bioSource: "ai",
        skills: ["Espresso Preparation", "Cash Handling", "Staff Training"],
        languages: ["Dutch", "English"],
        city: "Utrecht",
        country: "Netherlands",
        experiences: [
          {
            title: "Waitress",
            company: "Brasserie Stadhuis",
            startDate: "2017-06",
            endDate: "2019-08",
            isCurrent: false,
            category: "Hospitality",
          },
        ],
      },
      error: null,
    });

    const result = await analyzeResumeWithAi("Waitress - Brasserie Stadhuis, Utrecht, Netherlands. Languages: Dutch, English.", { skills: [], experiences: [] });

    expect(result.bio).toBe(GOOD_BIO);
    expect(result.experiences[0].title).toBe("Waitress");
    expect(result.languages).toEqual(["Dutch", "English"]);
  });
});
