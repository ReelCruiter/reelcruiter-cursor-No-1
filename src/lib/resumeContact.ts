import { fetchResumePdfBytes } from "@/lib/resumePreview";
import { extractTextFromResumeFile, resumeFileKind } from "@/lib/resumeFormats";
import {
  extractContactDetails,
  type ExtractedPhone,
} from "@/lib/resumePhoneExtract";

/**
 * Unlocked contact details (audit 2026-12-25, robust extraction
 * 2026-12-26): after a candidate applies, the employer sees the
 * full CV, but phone/email only existed inside the downloaded
 * file, never in the UI. Extract them from the full CV text so
 * the profile can show tel/mailto/LinkedIn/WhatsApp links.
 * Callers must only use this on the full (unlocked) CV
 * reference; blurred/locked views never reach this code, and the
 * storage policy refuses the bytes to anyone without access.
 * Phone parsing rules live in resumePhoneExtract.ts with the
 * 124-case corpus; the numbering-plan library dynamic-imports
 * there, only on this unlocked view.
 */
export interface ResumeContact {
  email: string | null;
  /** Best phone display string, kept for simple callers. */
  phone: string | null;
  phones: ExtractedPhone[];
  linkedin: string | null;
  whatsappUrl: string | null;
}

const EMPTY_CONTACT: ResumeContact = {
  email: null,
  phone: null,
  phones: [],
  linkedin: null,
  whatsappUrl: null,
};

export async function extractContactFromText(
  text: string,
  regionHint?: string | null,
): Promise<ResumeContact> {
  const details = await extractContactDetails(text, regionHint);
  return {
    email: details.email,
    phone: details.phones[0]?.display ?? null,
    phones: details.phones,
    linkedin: details.linkedin,
    whatsappUrl: details.whatsappUrl,
  };
}

/** Fetch the full CV bytes and extract its text (PDF/DOCX/TXT/HTML/RTF/ODT). */
export async function loadResumeText(url: string, fileName: string): Promise<string> {
  const bytes = await fetchResumePdfBytes(url);
  const file = new File([bytes as BlobPart], fileName || "Resume.pdf");
  return extractTextFromResumeFile(file);
}

export async function loadResumeContact(
  url: string,
  fileName: string,
  regionHint?: string | null,
): Promise<ResumeContact> {
  if (resumeFileKind({ name: fileName, type: "" }) === "image") {
    // Photo CVs have no OCR yet; contact stays in the file itself.
    return EMPTY_CONTACT;
  }
  const text = await loadResumeText(url, fileName);
  return extractContactFromText(text, regionHint);
}

/** tel: href with only dialable characters; (0) trunk dropped. */
export function phoneHref(phone: string): string {
  const cleaned = phone
    .replace(/\(\s*0\s*\)/g, "")
    .replace(/[^\d+]/g, "");
  return `tel:${cleaned}`;
}
