import { fetchResumePdfBytes } from "@/lib/resumePreview";
import { extractTextFromResumeFile, resumeFileKind } from "@/lib/resumeFormats";
import { isLikelyPhone } from "@/lib/resumePhoneRedact";

/**
 * Unlocked contact details (audit 2026-12-25): after a candidate
 * applies, the employer sees the full CV, but phone/email only
 * existed inside the downloaded file, never in the UI. Extract
 * them from the full CV text so the profile can show tel/mailto
 * links. Callers must only use this on the full (unlocked) CV
 * reference; blurred/locked views never reach this code, and the
 * storage policy refuses the bytes to anyone without access.
 */
export interface ResumeContact {
  email: string | null;
  phone: string | null;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const LABELED_PHONE_RE =
  /(?:phone|tel(?:ephone)?|mobile|cell|whatsapp|m(?:ob)?\.?)\s*[:\s]+([+\d][\d\s().-]{7,})/gi;
const PHONE_CANDIDATE_RE =
  /(?:\+\d{1,4}[\s().-]*)?\(?\d{2,4}\)?[\s.-]*\d{2,4}[\s.-]*\d{2,4}(?:[\s.-]*\d+)?/g;

export function extractContactFromText(text: string): ResumeContact {
  const email = text.match(EMAIL_RE)?.[0] ?? null;

  let phone: string | null = null;
  for (const match of text.matchAll(LABELED_PHONE_RE)) {
    const candidate = match[1].trim().replace(/[\s.-]+$/, "");
    if (isLikelyPhone(candidate)) {
      phone = candidate;
      break;
    }
  }
  if (!phone) {
    for (const match of text.matchAll(PHONE_CANDIDATE_RE)) {
      const candidate = match[0].trim().replace(/[\s.-]+$/, "");
      // Date ranges and bare years are rejected by isLikelyPhone.
      if (isLikelyPhone(candidate)) {
        phone = candidate;
        break;
      }
    }
  }
  return { email, phone };
}

/** Fetch the full CV bytes and extract its text (PDF/DOCX/TXT/HTML). */
export async function loadResumeText(url: string, fileName: string): Promise<string> {
  const bytes = await fetchResumePdfBytes(url);
  const file = new File([bytes as BlobPart], fileName || "Resume.pdf");
  return extractTextFromResumeFile(file);
}

export async function loadResumeContact(
  url: string,
  fileName: string,
): Promise<ResumeContact> {
  if (resumeFileKind({ name: fileName, type: "" }) === "image") {
    // Photo CVs have no OCR yet; contact stays in the file itself.
    return { email: null, phone: null };
  }
  const text = await loadResumeText(url, fileName);
  return extractContactFromText(text);
}

/** tel: href with only dialable characters. */
export function phoneHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
