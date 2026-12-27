import { cleanPostTitle, postKindOf, type FeedPostKind } from "@/lib/feedCards";
import { normalizeCurrencyCode } from "@/lib/currencies";
import type { OpenToWorkFields } from "@/lib/openToWorkFields";
import { OPEN_TO_WORK_INITIAL } from "@/lib/openToWorkFields";
import type { DbPostRow } from "@/lib/posts";
import { jobTypes, type VideoPost } from "@/lib/models";

const parseJobTypes = (raw: string | null | undefined): VideoPost["jobType"][] =>
  Array.from(
    new Set(
      (raw ?? "")
        .split(",")
        .map((part) => part.trim())
        .filter((part): part is VideoPost["jobType"] =>
          jobTypes.includes(part as VideoPost["jobType"]),
        ),
    ),
  );

export type EditablePostKind = Exclude<FeedPostKind, "experience">;

export interface CaptionFields {
  caption: string;
  hashtags: string;
}

const HASHTAG_LINE = /^(?:#[^\s#]+\s*)+$/;

/**
 * Feed posts store caption and hashtags together in description,
 * separated by a blank line. Split only a trailing hashtag-only
 * block back out so editing preserves both exactly.
 */
export function splitCaptionAndHashtags(description: string | null | undefined): CaptionFields {
  const text = (description ?? "").trim();
  if (!text) return { caption: "", hashtags: "" };
  const parts = text.split(/\n\s*\n/);
  const last = parts[parts.length - 1]?.trim() ?? "";
  if (parts.length > 1 && HASHTAG_LINE.test(last)) {
    return {
      caption: parts.slice(0, -1).join("\n\n").trim(),
      hashtags: last
        .split(/\s+/)
        .map((tag) => tag.replace(/^#/, ""))
        .join(" "),
    };
  }
  return { caption: text, hashtags: "" };
}

export function joinCaptionAndHashtags(caption: string, hashtags: string): string {
  const tags = hashtags
    .split(/\s+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith("#") ? tag : `#${tag}`))
    .join(" ");
  return [caption.trim(), tags].filter(Boolean).join("\n\n");
}

export function editablePostKind(post: Pick<DbPostRow, "post_kind" | "tag" | "is_workplace_video">): EditablePostKind {
  const kind = postKindOf(post);
  return kind === "experience" ? "community" : kind;
}

export function editPostHeading(kind: EditablePostKind): { title: string; subtitle: string } {
  switch (kind) {
    case "hiring":
      return { title: "Edit job", subtitle: "Update your job post details." };
    case "workplace":
      return {
        title: "Edit workplace post",
        subtitle: "Update the caption or replace the workplace video.",
      };
    case "open_to_work":
      return {
        title: "Edit open to work post",
        subtitle: "Update your caption, details, or replace the video.",
      };
    case "community":
      return {
        title: "Edit community post",
        subtitle: "Update the caption or replace the video.",
      };
  }
}

/** Tab that owns an edit form. Community keeps the author's side. */
export function editPostTab(post: DbPostRow): string {
  const kind = editablePostKind(post);
  return kind === "hiring" ? "hiring" : kind;
}

export function captionFieldsFromPost(post: DbPostRow): CaptionFields {
  const split = splitCaptionAndHashtags(post.description);
  // Very old rows can have the caption only in job_title.
  return split.caption ? split : { caption: post.job_title || "", hashtags: "" };
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  "€": "EUR",
  $: "USD",
  "£": "GBP",
  "₹": "INR",
  "₨": "PKR",
};

/** Best-effort inverse of the open-to-work salary range text. */
export function parseSalaryExpectation(
  salary: string | null | undefined,
): Pick<OpenToWorkFields, "salaryCurrency" | "salaryMin" | "salaryMax" | "salaryPeriod"> {
  const fallback = {
    salaryCurrency: OPEN_TO_WORK_INITIAL.salaryCurrency,
    salaryMin: "",
    salaryMax: "",
    salaryPeriod: OPEN_TO_WORK_INITIAL.salaryPeriod,
  };
  const text = (salary ?? "").trim();
  if (!text) return fallback;
  const period = /\/\s*(yr|year)\b/i.test(text)
    ? "year"
    : /\/\s*(mo|month)\b/i.test(text)
      ? "month"
      : "hour";
  const amounts = [...text.matchAll(/([€$£₹₨]|[A-Z]{3})?\s*([\d][\d.,]*\s*[kK]?)/g)]
    .map((match) => ({
      currency: match[1],
      amount: match[2].replace(/\s+/g, ""),
    }))
    .filter((item) => item.amount);
  if (!amounts.length) return { ...fallback, salaryPeriod: period };
  const rawCurrency = amounts.find((item) => item.currency)?.currency;
  const salaryCurrency = rawCurrency
    ? normalizeCurrencyCode(CURRENCY_SYMBOLS[rawCurrency] || rawCurrency)
    : fallback.salaryCurrency;
  return {
    salaryCurrency,
    salaryMin: amounts[0].amount,
    salaryMax: amounts[1]?.amount ?? "",
    salaryPeriod: period,
  };
}

export function openToWorkFieldsFromPost(post: DbPostRow): OpenToWorkFields {
  return {
    ...OPEN_TO_WORK_INITIAL,
    ...captionFieldsFromPost(post),
    desiredRole: post.desired_role || "",
    country: post.country || "",
    city: post.city || "",
    jobTypes: parseJobTypes(post.job_type),
    immediate: !!post.immediate_start,
    ...parseSalaryExpectation(post.salary),
  };
}

export interface FeedPostUpdateInput {
  kind: Exclude<EditablePostKind, "hiring">;
  caption: string;
  hashtags: string;
  /** Open-to-work only; undefined preserves the stored value. */
  desiredRole?: string;
  city?: string;
  country?: string;
  preferredLocation?: string;
  jobTypes?: OpenToWorkFields["jobTypes"];
  immediateStart?: boolean;
  salaryExpectation?: string;
}

/**
 * Database fields for a non-job edit. Deliberately omits every
 * job-only and location column for workplace/community posts, so
 * saving can never demand or erase a job location. Open-to-work
 * location is optional and written only when the form supplies it.
 */
export function buildFeedPostUpdate(input: FeedPostUpdateInput): Record<string, unknown> {
  const caption = input.caption.trim();
  const updates: Record<string, unknown> = {
    job_title: cleanPostTitle(caption, input.kind),
    description: joinCaptionAndHashtags(caption, input.hashtags),
    post_kind: input.kind,
  };
  if (input.kind === "workplace") updates.is_workplace_video = true;
  if (input.kind !== "open_to_work") return updates;

  if (input.desiredRole !== undefined) updates.desired_role = input.desiredRole.trim() || null;
  if (input.city !== undefined) updates.city = input.city.trim() || null;
  if (input.country !== undefined) updates.country = input.country.trim() || null;
  if (input.preferredLocation !== undefined) {
    updates.preferred_location = input.preferredLocation.trim() || null;
  }
  if (input.jobTypes !== undefined) {
    updates.job_type = input.jobTypes.length ? input.jobTypes.join(",") : null;
  }
  if (input.immediateStart !== undefined) updates.immediate_start = input.immediateStart;
  if (input.salaryExpectation !== undefined) {
    updates.salary = input.salaryExpectation.trim() || null;
  }
  return updates;
}
