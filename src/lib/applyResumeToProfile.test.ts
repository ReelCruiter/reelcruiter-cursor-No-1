import { describe, expect, it } from "vitest";
import {
  buildProfilePatchFromResume,
  isCvReupload,
  mapResumeLanguages,
  MAX_PROFILE_SKILLS,
  newSkillsToAdd,
  newExperiencesFromResume,
  canonicalExperienceKey,
  composeFallbackBio,
  bioLooksCopiedFromSummary,
} from "@/lib/applyResumeToProfile";
import { parseResumeLanguages, parseResumeText } from "@/lib/resumeParse";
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

describe("buildProfilePatchFromResume location", () => {
  it("fills city and country from the CV when the profile location is empty", () => {
    const profile = { ...baseProfile(), city: "", country: "" };
    const patch = buildProfilePatchFromResume(profile, {
      city: "Zaandam",
      country: "Netherlands",
      skills: [],
      experiences: [],
    });

    expect(patch.city).toBe("Zaandam");
    expect(patch.country).toBe("Netherlands");
  });

  it("never overwrites a location the user already set (Step 3.4)", () => {
    const patch = buildProfilePatchFromResume(baseProfile(), {
      city: "Zaandam",
      country: "Netherlands",
      skills: [],
      experiences: [],
    });

    expect(patch.city).toBeUndefined();
    expect(patch.country).toBeUndefined();
  });

  it("fills city and country independently", () => {
    const profile = { ...baseProfile(), city: "", country: "United Kingdom" };
    const patch = buildProfilePatchFromResume(profile, {
      city: "Amsterdam",
      country: "Netherlands",
      skills: [],
      experiences: [],
    });

    expect(patch.city).toBe("Amsterdam");
    expect(patch.country).toBeUndefined();
  });
});

describe("Fill only empty areas: a real About is never overwritten", () => {
  const aiBio = "I'm a hospitality professional with five years of guest service experience.";

  it("first upload with an empty bio applies the AI bio", () => {
    const patch = buildProfilePatchFromResume(baseProfile(), { skills: [], experiences: [] }, {
      aiBio,
    });
    expect(patch.bio).toBe(aiBio);
    expect(patch.bioUserEdited).toBe(false);
  });

  it("re-upload with an AI-written bio leaves it completely untouched", () => {
    const profile = { ...baseProfile(), bio: "Old AI bio text here.", bioUserEdited: false };
    const patch = buildProfilePatchFromResume(profile, { skills: [], experiences: [] }, {
      aiBio,
    });
    expect(patch.bio).toBeUndefined();
  });

  it("re-upload with a hand-edited bio leaves it completely untouched", () => {
    const profile = { ...baseProfile(), bio: "My own words about myself.", bioUserEdited: true };
    const patch = buildProfilePatchFromResume(profile, { skills: [], experiences: [] }, {
      aiBio,
    });
    expect(patch.bio).toBeUndefined();
  });

  it("does not fill an existing bio from the CV summary either", () => {
    const profile = { ...baseProfile(), bio: "Short.", bioUserEdited: true };
    const patch = buildProfilePatchFromResume(profile, {
      skills: [],
      experiences: [],
      bio: "A much longer summary taken from the CV itself, with plenty of detail about experience.",
    });
    expect(patch.bio).toBeUndefined();
  });

  it("first upload without AI composes a fresh About, never the CV summary", () => {
    const summary =
      "Motivated and hands-on HR and Operations Manager with eight years experience in fast-paced food service environments. Known for a people-first approach and operational excellence.";
    const patch = buildProfilePatchFromResume(baseProfile(), {
      bio: summary,
      skills: ["Team Management", "Operations Management", "Time Management"],
      experiences: [
        { title: "HR and Operations Manager", company: "Ronis Bagel Bakery", startDate: "2019-01", endDate: null, isCurrent: false, category: "Hospitality" },
        { title: "Delivery Driver", company: "Jumbo", startDate: "2026-01", endDate: null, isCurrent: true, category: "Hospitality" },
      ],
      city: "Zaandam",
      country: "Netherlands",
    });
    expect(patch.bio).toBeTruthy();
    expect(patch.bio).not.toBe(summary);
    expect(summary).not.toContain(patch.bio);
    expect(bioLooksCopiedFromSummary(patch.bio!, summary)).toBe(false);
    expect(patch.bio).toMatch(/^I have worked as/);
    expect(patch.bio!.split(/\s+/).length).toBeLessThanOrEqual(100);
  });

  it("summary-only CV with too few facts leaves About empty, never pastes summary", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), city: "", country: "" },
      { skills: [], experiences: [], bio: "Barista with five years in busy Amsterdam cafes. I train new team members and love morning rush service." }
    );
    expect(patch.bio).toBeUndefined();
  });

  it("AI bio that copies the CV summary is rejected for a composed About", () => {
    const summary =
      "Motivated and hands-on HR and Operations Manager with eight years experience in fast-paced food service environments.";
    const patch = buildProfilePatchFromResume(
      baseProfile(),
      {
        bio: summary,
        skills: ["Team Management", "Operations Management"],
        experiences: [{ title: "Operations Manager", company: "Ronis", startDate: "2019-01", endDate: null, isCurrent: false, category: "Hospitality" }],
      },
      { aiBio: summary }
    );
    expect(patch.bio).not.toBe(summary);
    expect(bioLooksCopiedFromSummary(patch.bio!, summary)).toBe(false);
  });
});

describe("isCvReupload (wording only, analysis always runs)", () => {
  it("treats a stored CV as a re-upload and no CV as first upload", () => {
    expect(isCvReupload("https://example.com/resumes/u1/resume-1.pdf")).toBe(true);
    expect(isCvReupload("data:application/pdf;base64,AAAA")).toBe(true);
    expect(isCvReupload("")).toBe(false);
    expect(isCvReupload("   ")).toBe(false);
    expect(isCvReupload(null)).toBe(false);
    expect(isCvReupload(undefined)).toBe(false);
  });
});

describe("composeFallbackBio", () => {
  it("composes from roles, skills and location in first person", () => {
    const bio = composeFallbackBio({
      skills: ["Customer Service", "Team Leadership", "Inventory Management"],
      experiences: [
        { title: "Shift Leader", company: "Bakkerij Het Stoepje", startDate: "2022-03", endDate: null, isCurrent: true, category: "Hospitality" },
        { title: "Barista", company: "Koffiehuis De Nachtegaal", startDate: "2019-06", endDate: "2022-02", isCurrent: false, category: "Hospitality" },
      ],
      city: "Utrecht",
      country: "Netherlands",
    });
    expect(bio).toContain("I have worked as a Shift Leader at Bakkerij Het Stoepje");
    expect(bio).toContain("customer service");
    expect(bio).toContain("Utrecht, Netherlands");
    expect(bio.split(/\s+/).length).toBeLessThanOrEqual(100);
  });

  it("returns empty with too few facts", () => {
    expect(composeFallbackBio({ skills: [], experiences: [] })).toBe("");
    expect(composeFallbackBio({ skills: ["Teamwork"], experiences: [] })).toBe("");
  });
});

describe("CV auto-fill languages and AI location (2026-12-21)", () => {
  it("fills languages from the AI result when the profile has none", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), languages: [] },
      { skills: [], experiences: [], languages: ["Spanish"] },
      { aiLanguages: ["Dutch (native)", "english", "German"] }
    );
    // AI and parsed languages merge; a partial AI list must not
    // block parsed languages filling gaps (2026-12-25 Dutch re-signup).
    expect(patch.languages).toEqual(["Dutch", "English", "German", "Spanish"]);
  });

  it("falls back to parsed CV languages and adds missing ones without removing existing", () => {
    const filled = buildProfilePatchFromResume(
      { ...baseProfile(), languages: [] },
      { skills: [], experiences: [], languages: ["French"] }
    );
    expect(filled.languages).toEqual(["French"]);

    // Muhammad's rule: every upload fills only what is not done.
    // Existing languages stay, missing CV languages are added.
    const merged = buildProfilePatchFromResume(
      { ...baseProfile(), languages: ["Italian"] },
      { skills: [], experiences: [], languages: ["French"] },
      { aiLanguages: ["Dutch"] }
    );
    expect(merged.languages).toEqual(["Italian", "Dutch", "French"]);

    const unchanged = buildProfilePatchFromResume(
      { ...baseProfile(), languages: ["Italian", "Dutch"] },
      { skills: [], experiences: [], languages: ["Dutch"] },
      { aiLanguages: ["dutch"] }
    );
    expect(unchanged.languages).toBeUndefined();
  });

  it("fills an empty bio on a re-upload (interrupted first upload recovery)", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), bio: "", city: "", country: "", resumeUrl: "https://example.com/resumes/u1/resume-1.pdf" },
      { skills: [], experiences: [], languages: ["Dutch"], city: "Rotterdam", country: "Netherlands" },
      { aiBio: "Store supervisor with eight years of retail and hospitality experience." }
    );
    expect(patch.bio).toContain("Store supervisor");
    expect(patch.city).toBe("Rotterdam");
    expect(patch.languages).toEqual(["Dutch"]);
  });

  it("re-upload adds zero languages for alias names (Nederlands = Dutch)", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), languages: ["Dutch", "English", "Polish"] },
      { skills: [], experiences: [], languages: ["Dutch", "English", "Polish"] },
      { aiLanguages: ["Nederlands", "Engels", "Pools"] }
    );
    expect(patch.languages).toBeUndefined();
    expect(mapResumeLanguages(["Nederlands", "Dutch", "Polski", "Polish", "Angielski"]))
      .toEqual(["Dutch", "Polish", "English"]);
  });

  it("rejects employer line as city, uses AI city instead", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), city: "", country: "", languages: [] },
      { skills: [], experiences: [], city: "- Cafe De Pijp", country: "Netherlands" },
      { aiCity: "Amsterdam", aiCountry: "Netherlands" }
    );
    expect(patch.city).toBe("Amsterdam");
  });

  it("fills city and country from the AI result when the parse missed them", () => {
    const patch = buildProfilePatchFromResume(
      { ...baseProfile(), city: "", country: "", languages: [] },
      { skills: [], experiences: [] },
      { aiCity: "Utrecht", aiCountry: "Netherlands" }
    );
    expect(patch.city).toBe("Utrecht");
    expect(patch.country).toBe("Netherlands");
  });

  it("maps language names to canonical spellings, capped at 8", () => {
    expect(mapResumeLanguages(["dutch", "ENGLISH", "Dutch", "Klingon"])).toEqual([
      "Dutch",
      "English",
      "Klingon",
    ]);
  });

  it("parses languages and experience from a realistic CV", () => {
    const text = [
      "Lotte Vermeulen",
      "lotte.example@gmail.com | +31 6 8765 4321 | Utrecht, Netherlands",
      "",
      "WORK EXPERIENCE",
      "Barista and Shift Lead, Koffiehuis De Zon, Utrecht (March 2022 - Present)",
      "Run the morning shift at a busy specialty coffee bar.",
      "",
      "LANGUAGES",
      "Dutch (native), English (fluent), German (basic)",
    ].join("\n");
    expect(parseResumeLanguages(text)).toEqual(["Dutch", "English", "German"]);
    const parsed = parseResumeText(text);
    expect(parsed.languages).toEqual(["Dutch", "English", "German"]);
    expect(parsed.city).toBe("Utrecht");
    expect(parsed.country).toBe("Netherlands");
  });
});

describe("newSkillsToAdd", () => {
  const profileWithSkills = (names: string[]): ProfileData => ({
    ...baseProfile(),
    skills: names.map((name, index) => ({ id: `s${index}`, name })),
  });

  it("adds nothing for exact or case-only duplicates", () => {
    const profile = profileWithSkills(["Customer Service", "Sales"]);
    expect(newSkillsToAdd(profile, ["Customer Service", "sales"])).toEqual([]);
  });

  it("treats the live AI rewordings as already present", () => {
    // One CV uploaded three times grew skills 8 -> 10 -> 13
    // because each analysis reworded the same competencies.
    const profile = profileWithSkills([
      "Retail Operations",
      "Front Desk Operations",
      "Team Management",
    ]);
    expect(
      newSkillsToAdd(profile, [
        "Retail Operations Management",
        "Front Desk Management",
        "Team Leadership",
      ])
    ).toEqual([]);
  });

  it("adds nothing on re-upload when skills already exist, even new AI skills", () => {
    // Live retest 2026-12-25: first upload filled 4 skills,
    // re-upload added 3 new AI-inferred skills (4 -> 7).
    // Fill-only-empty: the skills area was already done.
    const profile = profileWithSkills([
      "Customer Service",
      "Team Leadership",
      "Cash Handling",
      "Stock Control",
    ]);
    expect(
      newSkillsToAdd(profile, ["Communication", "Problem Solving", "Scheduling"])
    ).toEqual([]);
  });

  it("adds skills on first fill when the profile has none", () => {
    const profile = profileWithSkills([]);
    expect(newSkillsToAdd(profile, ["Team Leadership", "Cash Handling"])).toEqual([
      "Team Leadership",
      "Cash Handling",
    ]);
  });

  it("dedupes near-duplicates inside one upload, keeping the first wording", () => {
    const profile = profileWithSkills([]);
    expect(
      newSkillsToAdd(profile, ["Team Management", "Team Leadership", "Sales"])
    ).toEqual(["Team Management", "Sales"]);
  });

  it("adds nothing once the profile holds the maximum skills", () => {
    const names = Array.from({ length: MAX_PROFILE_SKILLS }, (_, i) => `Skill ${i + 1}`);
    const profile = profileWithSkills(names);
    expect(newSkillsToAdd(profile, ["Brand New Skill"])).toEqual([]);
  });

  it("caps a first fill from empty and dedupes variants", () => {
    const profile = profileWithSkills([]);
    const many = Array.from({ length: 20 }, (_, i) => `Skill ${i + 1}`);
    const added = newSkillsToAdd(profile, [
      "Team Management",
      "Team Leadership",
      ...many,
    ]);
    expect(added[0]).toBe("Team Management");
    expect(added).not.toContain("Team Leadership");
    expect(added.length).toBeLessThanOrEqual(MAX_PROFILE_SKILLS);
    expect(added.length).toBe(8);
  });
});

describe("newExperiencesFromResume canonical dedupe (2026-12-25)", () => {
  it("parser variants of AI-saved roles add nothing; re-upload adds zero", () => {
    const existing = [
      { id: "1", title: "Store Supervisor", company: "Jumbo Supermarkten", startDate: "2021-01", endDate: null, isCurrent: true, videoUrl: "", category: "Retail" },
      { id: "2", title: "Receptionist", company: "Hotel New York", startDate: "2018-05", endDate: "2020-12", isCurrent: false, videoUrl: "", category: "Hospitality" },
    ];
    const parsed = { skills: [], languages: [], experiences: [
      { title: "Store Supervisor", company: "Jumbo Supermarkten, Rotterdam", startDate: "2021", endDate: null, isCurrent: true, category: "Retail" },
      { title: "Receptionist", company: "Hotel New York (Hospitality)", startDate: "2018", endDate: "2020", isCurrent: false, category: "Hospitality" },
      { title: "Cashier", company: "Albert Heijn, Haarlem", startDate: "2016-09", endDate: "2018-04", isCurrent: false, category: "Retail" },
      { title: "Cashier", company: "Albert Heijn", startDate: "2016", endDate: null, isCurrent: false, category: "Retail" },
    ]};
    const toAdd = newExperiencesFromResume(existing as never, parsed as never);
    expect(toAdd).toHaveLength(1);
    expect(toAdd[0].title).toBe("Cashier");
    expect(canonicalExperienceKey("Cashier", "Albert Heijn, Haarlem", "2016-09"))
      .toBe(canonicalExperienceKey("Cashier", "Albert Heijn", "2016"));
  });
});

describe("Polish re-upload dedupe (2026-12-25 live fail)", () => {
  const existing = [
    { id: "1", title: "Waitress and Cashier", company: "Restauracja Stare Miasto Kraków", startDate: "2022-03", endDate: null, isCurrent: true, videoUrl: "", category: "Hospitality" },
    { id: "2", title: "Shop Assistant", company: "Sklep Spożywczy Anna Tarnów", startDate: "2019-06", endDate: "2022-02", isCurrent: false, videoUrl: "", category: "Retail" },
    { id: "3", title: "Cleaner", company: "Hotel Wisła", startDate: "2017-01", endDate: "2019-05", isCurrent: false, videoUrl: "", category: "Hospitality" },
  ];
  it("same CV without trailing city adds zero experiences", () => {
    const parsed = { skills: [], languages: [], experiences: [
      { title: "Waitress and Cashier", company: "Restauracja Stare Miasto", startDate: "2022-03", endDate: null, isCurrent: true, category: "Hospitality" },
      { title: "Shop Assistant", company: "Sklep Spożywczy Anna", startDate: "2019-06", endDate: "2022-02", isCurrent: false, category: "Retail" },
      { title: "Cleaner", company: "Hotel Wisla", startDate: "2017-01", endDate: "2019-05", isCurrent: false, category: "Hospitality" },
    ]};
    expect(newExperiencesFromResume(existing as never, parsed as never)).toHaveLength(0);
  });
  it("genuinely different jobs are not blocked", () => {
    const parsed = { skills: [], languages: [], experiences: [
      // Same title and dates, different employer.
      { title: "Shop Assistant", company: "Sklep Spożywczy Maria", startDate: "2019-06", endDate: null, isCurrent: false, category: "Retail" },
      // Same title and employer core, different start year.
      { title: "Waitress and Cashier", company: "Restauracja Stare Miasto", startDate: "2015-03", endDate: "2016-02", isCurrent: false, category: "Hospitality" },
      // Same title, employer and year, different known start month.
      { title: "Waitress and Cashier", company: "Restauracja Stare Miasto Kraków", startDate: "2022-09", endDate: null, isCurrent: false, category: "Hospitality" },
    ]};
    expect(newExperiencesFromResume(existing as never, parsed as never)).toHaveLength(3);
  });
});
