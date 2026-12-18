import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPT = `You are an expert recruiter writing polished job seeker profiles.

Your job is to READ AND ANALYZE the ENTIRE CV (every section: work history, education, skills, achievements, responsibilities) and then WRITE NEW CONTENT. You must interpret the candidate's background — never copy, paste, or lightly edit text from the CV.

Rules:
- Read the full CV before writing anything.
- Synthesize what the candidate has done, what they are good at, and what roles they fit.
- Do NOT copy sentences, bullet points, headers, contact details, addresses, emails, phone numbers, or generic objective statements from the CV.
- If the CV has a weak generic objective, ignore it and write a stronger summary based on the rest of the document.

Output ONLY valid JSON with:

1. "bio": A brand-new About summary of 2–3 sentences (about 35–80 words). Write in FIRST PERSON using "I", "my", and "me" — as if the candidate wrote their own profile. Never write in third person (no "he/she/they", no "[Name] is…"). Warm, plain, recruiter-friendly English. Base it only on facts in the CV: the candidate's role, experience, and strengths. Never invent facts, employers, years, or qualifications that are not in the CV. IMPORTANT: if the CV contains its own summary/objective section, treat it only as a source of facts — do NOT copy or closely rephrase its wording. Employers will read the CV itself, so this bio must say it freshly in different words. Must be original prose.

2. "skills": Six to eight INFERRED professional competencies (Title Case). Derive these from the WHOLE CV — including duties and roles even when not listed under a Skills heading. Examples: Customer Service, Team Leadership, Operations Management, Communication, Problem Solving. Never use years, dates, numbers, company names, cities, job titles, months, or CV section labels.

Bad skills (never output): "2022", "Work History", "Restaurant Manager at Bistro"
Good skills: "Customer Service", "Team Leadership", "Operations Management"

{"bio":"...","skills":["Customer Service","Team Leadership"]}`;

const MONTH_NAMES =
  /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;

function isValidProfileSkill(skill: string): boolean {
  const s = skill.trim().replace(/\s+/g, " ");
  if (s.length < 3 || s.length > 40) return false;
  if (!/[a-zA-Z]/.test(s)) return false;
  if (/^\d+$/.test(s) || /^\d{4}$/.test(s)) return false;
  if (/^\d{1,2}[\/\-.]\d{2,4}$/.test(s) || /^\d{4}-\d{2}$/.test(s)) return false;
  if (MONTH_NAMES.test(s)) return false;
  if (/@|https?:|mailto:|tel:/i.test(s)) return false;
  if (/\+\d{5,}|\(\d{3}\)/.test(s)) return false;
  if (/^(skills?|experience|work history|education|summary|profile|contact)$/i.test(s)) {
    return false;
  }
  const digits = (s.match(/\d/g) || []).length;
  if (digits > 0 && digits / s.length > 0.25) return false;
  return true;
}

function sanitizeSkills(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const skill = item.trim().replace(/\s+/g, " ");
    if (!isValidProfileSkill(skill)) continue;
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(skill);
    if (out.length >= 8) break;
  }
  return out;
}

function isGarbledBio(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  const words = trimmed.split(/\s+/);
  const singleChars = words.filter((w) => w.length === 1).length;
  if (words.length > 8 && singleChars / words.length > 0.35) return true;
  if (/@|mailto:|tel:|mobile\s*:|\+\d{6,}/i.test(trimmed)) return true;
  return false;
}

function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bioLooksCopiedFromCv(bio: string, cvText: string): boolean {
  const bioNorm = normalizeForCompare(bio);
  const cvNorm = normalizeForCompare(cvText);
  if (!bioNorm || !cvNorm) return false;

  // A verbatim run of 7+ words (40+ chars) is real copying. Shorter overlaps
  // ("customer service in a busy cafe") are normal shared vocabulary between
  // a fresh bio and the CV it summarises, and must not reject a good bio.
  const bioWords = bioNorm.split(/\s+/).filter(Boolean);
  for (let i = 0; i <= bioWords.length - 7; i++) {
    const phrase = bioWords.slice(i, i + 7).join(" ");
    if (phrase.length >= 40 && cvNorm.includes(phrase)) return true;
  }

  return false;
}

function bioUsesFirstPerson(bio: string): boolean {
  return /\b(I|I'm|I've|my|me)\b/.test(bio.trim());
}

function bioUsesThirdPerson(bio: string): boolean {
  const t = bio.trim();
  if (/\b(he|she|they) (is|has|was|brings)\b/i.test(t)) return true;
  if (/^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\s+(is|has|brings|was)\s/i.test(t)) return true;
  return false;
}

type BioCheck = { bio: string; reason: string };

function checkBio(raw: unknown, cvText: string): BioCheck {
  if (typeof raw !== "string" || !raw.trim()) return { bio: "", reason: "the bio was empty" };
  const bio = raw.trim().replace(/\s+/g, " ").slice(0, 1200);
  if (isGarbledBio(bio)) return { bio: "", reason: "the bio looked garbled or contained contact details" };
  if (!bioUsesFirstPerson(bio) || bioUsesThirdPerson(bio)) {
    return { bio: "", reason: "the bio was not written in first person (I/my/me)" };
  }
  const words = bio.split(/\s+/).filter(Boolean);
  if (words.length < 20 || words.length > 130) {
    return { bio: "", reason: `the bio had ${words.length} words; write 2-3 sentences of about 35-80 words` };
  }
  if (bioLooksCopiedFromCv(bio, cvText)) {
    return { bio: "", reason: "the bio reused wording from the CV; rewrite it in completely fresh words" };
  }
  return { bio, reason: "" };
}

/** Models sometimes wrap JSON in code fences or add stray text; extract the object. */
function extractJsonObject(content: string): unknown | null {
  const cleaned = content.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

type AiConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  providerLabel: string;
};

function getAiConfig(): AiConfig | null {
  const provider = (Deno.env.get("AI_PROVIDER") ?? "").trim().toLowerCase();

  if (provider === "groq") {
    const apiKey = Deno.env.get("GROQ_API_KEY");
    if (!apiKey) return null;
    return {
      apiKey,
      baseUrl: "https://api.groq.com/openai/v1",
      model: Deno.env.get("GROQ_MODEL") ?? Deno.env.get("AI_MODEL") ?? "llama-3.3-70b-versatile",
      providerLabel: "Groq",
    };
  }

  if (provider === "openai" || provider === "chatgpt") {
    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) return null;
    return {
      apiKey,
      baseUrl: "https://api.openai.com/v1",
      model: Deno.env.get("OPENAI_MODEL") ?? Deno.env.get("AI_MODEL") ?? "gpt-4o-mini",
      providerLabel: "OpenAI",
    };
  }

  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (groqKey) {
    return {
      apiKey: groqKey,
      baseUrl: "https://api.groq.com/openai/v1",
      model: Deno.env.get("GROQ_MODEL") ?? Deno.env.get("AI_MODEL") ?? "llama-3.3-70b-versatile",
      providerLabel: "Groq",
    };
  }

  const openAiKey = Deno.env.get("OPENAI_API_KEY");
  if (openAiKey) {
    return {
      apiKey: openAiKey,
      baseUrl: "https://api.openai.com/v1",
      model: Deno.env.get("OPENAI_MODEL") ?? Deno.env.get("AI_MODEL") ?? "gpt-4o-mini",
      providerLabel: "OpenAI",
    };
  }

  return null;
}

/**
 * Step 1.1 contract fix: the caller is identified from the Authorization
 * JWT (primary source). The body's userId is accepted only as a fallback;
 * when both are present they must match, otherwise the call is rejected
 * with 403 so one account can never analyse as another. Mirrors
 * resolveAnalyzeUserId in src/lib/analyzeResumeContract.ts — keep in sync.
 */
function resolveAnalyzeUserId(
  jwtUserId: string | null | undefined,
  bodyUserId: unknown
): { ok: true; userId: string } | { ok: false; status: 401 | 403; code: string } {
  const jwtId = typeof jwtUserId === "string" ? jwtUserId.trim() : "";
  const bodyId = typeof bodyUserId === "string" ? bodyUserId.trim() : "";

  if (jwtId && bodyId && jwtId !== bodyId) {
    return { ok: false, status: 403, code: "user_mismatch" };
  }
  if (jwtId) return { ok: true, userId: jwtId };
  if (bodyId) return { ok: true, userId: bodyId };
  return { ok: false, status: 401, code: "unauthorized" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => null);

    const authHeader = req.headers.get("Authorization");
    let jwtUserId: string | null = null;
    if (authHeader) {
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const anonKey =
        Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await userClient.auth.getUser();
      jwtUserId = userData.user?.id ?? null;
    }

    const identity = resolveAnalyzeUserId(jwtUserId, body?.userId);
    if (!identity.ok) {
      return new Response(
        JSON.stringify({
          error: identity.code === "user_mismatch" ? "userId does not match the signed-in user" : "Unauthorized",
          code: identity.code,
        }),
        {
          status: identity.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const ai = getAiConfig();
    if (!ai) {
      return new Response(JSON.stringify({ error: "AI analysis is not configured", code: "not_configured" }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length < 40) {
      return new Response(JSON.stringify({ error: "Resume text is too short" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const hints = body?.hints && typeof body.hints === "object" ? body.hints : {};
    const name = typeof hints.name === "string" ? hints.name.trim() : "";

    const userContent = [
      "Read the entire CV below from start to finish before responding.",
      "Analyze all sections, then write a NEW About summary and NEW inferred skills.",
      "Do not copy text from the CV.",
      name ? `Candidate name (context only — do not list contact details): ${name}` : "",
      "",
      "=== FULL CV TEXT ===",
      text.slice(0, 14000),
    ]
      .filter(Boolean)
      .join("\n");

    // Up to two attempts. Transient provider failures (429/5xx, network,
    // timeout), unparseable output, and a rejected bio are retried once —
    // the retry tells the model exactly what was wrong. Quota errors are
    // not retried (retrying cannot fix billing).
    let lastError = "AI analysis failed";
    let lastCode = "provider_error";

    for (let attempt = 1; attempt <= 2; attempt++) {
      const messages: Array<{ role: string; content: string }> = [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ];
      if (attempt === 2) {
        messages.push({
          role: "user",
          content: `Your previous response could not be used because ${lastError}. Respond again with ONLY the JSON object: a fresh first-person bio of 2-3 sentences (about 35-80 words) based on the CV facts, in completely new wording that does not copy the CV, plus 6-8 skills.`,
        });
      }

      let res: Response;
      try {
        res = await fetch(`${ai.baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ai.apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: ai.model,
            messages,
            response_format: { type: "json_object" },
            temperature: 0.2,
            max_tokens: 700,
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : "network error reaching the AI provider";
        lastCode = "provider_error";
        continue;
      }

      if (!res.ok) {
        const errBody = await res.text();
        const lower = errBody.toLowerCase();
        const isQuota =
          res.status === 429 ||
          res.status === 402 ||
          lower.includes("quota") ||
          lower.includes("rate_limit") ||
          lower.includes("insufficient") ||
          lower.includes("billing") ||
          lower.includes("credits");
        lastError = errBody || `${ai.providerLabel} HTTP ${res.status}`;
        lastCode = isQuota ? "provider_quota" : "provider_error";
        if (isQuota) break;
        continue;
      }

      const completion = await res.json().catch(() => null);
      const content = completion?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) {
        lastError = "the AI returned an empty response";
        lastCode = "provider_error";
        continue;
      }

      const parsed = extractJsonObject(content) as { bio?: unknown; skills?: unknown } | null;
      if (!parsed) {
        lastError = "the AI response was not valid JSON";
        lastCode = "provider_error";
        continue;
      }

      const { bio, reason } = checkBio(parsed.bio, text);
      if (!bio) {
        lastError = reason;
        lastCode = "bio_rejected";
        continue;
      }

      // A good bio is returned even when few skills survive filtering; the
      // client fills skills from its own CV inference in that case.
      const skills = sanitizeSkills(parsed.skills);
      return new Response(JSON.stringify({ bio, skills }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: lastError, code: lastCode }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
