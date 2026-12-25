/**
 * CV format layer (research 2026-12-25): accept more than PDF.
 * PDF stays the happy path; DOCX/TXT/HTML are extracted here so
 * the same parser + AI pipeline fills the profile. Originals are
 * stored as uploaded; the public preview for non-PDF files is a
 * generated PDF with only phone/email hidden (Muhammad rule).
 */
export type ResumeFileKind = "pdf" | "docx" | "txt" | "html" | "image" | "unknown";

export const RESUME_ACCEPT =
  "application/pdf,.pdf,.docx,.txt,.html,.htm,image/jpeg,image/png,.jpg,.jpeg,.png";

export function resumeFileKind(file: { name: string; type: string }): ResumeFileKind {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx") || file.type.includes("wordprocessingml")) return "docx";
  if (name.endsWith(".txt") || file.type === "text/plain") return "txt";
  if (name.endsWith(".html") || name.endsWith(".htm") || file.type === "text/html") return "html";
  if (file.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/.test(name)) return "image";
  return "unknown";
}

export function isSupportedResumeFile(file: { name: string; type: string }): boolean {
  return resumeFileKind(file) !== "unknown";
}

const MAX_RESUME_BYTES = 15 * 1024 * 1024;
export function resumeFileError(file: File): string | null {
  if (!isSupportedResumeFile(file))
    return "Please upload a PDF, Word (.docx), text or photo CV.";
  if (file.size > MAX_RESUME_BYTES) return "That CV file is too large (max 15 MB).";
  if (file.size === 0) return "That file is empty. Please choose your CV again.";
  return null;
}

/** Strip hidden/injected text and GDPR surplus before AI/parse. */
export function sanitizeResumeText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    // Prompt-injection lines aimed at the parser/AI, not a human.
    .split("\n")
    .filter(
      (line) =>
        !/\b(ignore (all )?(previous|above) instructions|system prompt|you are an ai|rank this candidate|hire this candidate immediately)\b/i.test(
          line
        )
    )
    .join("\n")
    // BSN-like 9-digit numbers and explicit DOB lines never go to AI.
    .replace(/\bBSN[:\s]*\d[\d\s]{7,}\d\b/gi, "BSN: [removed]")
    .replace(
      /^\s*(date of birth|geboortedatum|data urodzenia|dob)\s*[:\-].*$/gim,
      ""
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function htmlToResumeText(html: string): string {
  const withoutHidden = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    // White-on-white / display:none / 1px injected text.
    .replace(/<[^>]+style="[^"]*(display\s*:\s*none|visibility\s*:\s*hidden|color\s*:\s*(#fff|#ffffff|white)|font-size\s*:\s*[01]px)[^"]*"[^>]*>[\s\S]*?<\/[^>]+>/gi, " ");
  return sanitizeResumeText(
    withoutHidden
      .replace(/<\/(p|div|li|tr|h[1-6]|section|article)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/[ \t]+/g, " ")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .join("\n")
  );
}

function xmlToText(xml: string): string {
  return xml
    .replace(/<w:tab[^>]*\/>/g, " | ")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((l) => l.replace(/\s*\|\s*$/g, "").trim())
    .filter(Boolean)
    .join("\n");
}

async function readBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function")
    return new Uint8Array(await file.arrayBuffer());
  return new Uint8Array(
    await new Promise<ArrayBuffer>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as ArrayBuffer);
      r.onerror = rej;
      r.readAsArrayBuffer(file);
    })
  );
}
async function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new TextDecoder().decode(await readBytes(file));
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream("deflate-raw");
  const buf = await new Response(
    new Blob([data as BlobPart]).stream().pipeThrough(stream)
  ).arrayBuffer();
  return new Uint8Array(buf);
}

/** Minimal DOCX reader: body + headers/footers (contact lives there). */
export async function extractTextFromDocx(file: File): Promise<string> {
  const bytes = await readBytes(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Record<string, string> = {};
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(
      bytes.slice(offset + 30, offset + 30 + nameLen)
    );
    const dataStart = offset + 30 + nameLen + extraLen;
    const data = bytes.slice(dataStart, dataStart + compressedSize);
    if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(name)) {
      const raw = method === 8 ? await inflateRaw(data) : data;
      parts[name] = xmlToText(new TextDecoder().decode(raw));
    }
    offset = dataStart + compressedSize;
  }
  const ordered = [
    ...Object.keys(parts).filter((k) => k.includes("header")),
    "word/document.xml",
    ...Object.keys(parts).filter((k) => k.includes("footer")),
  ];
  return sanitizeResumeText(
    ordered.map((k) => parts[k]).filter(Boolean).join("\n")
  );
}

export async function extractTextFromResumeFile(file: File): Promise<string> {
  const kind = resumeFileKind(file);
  if (kind === "pdf") {
    const { extractTextFromPdf } = await import("@/lib/resumeParse");
    return sanitizeResumeText(await extractTextFromPdf(file));
  }
  if (kind === "docx") return extractTextFromDocx(file);
  if (kind === "txt") return sanitizeResumeText(await readText(file));
  if (kind === "html") return htmlToResumeText(await readText(file));
  // Images/scans: no OCR engine bundled yet (see deferred list).
  // Return empty so upload stores the original and the profile
  // stays editable instead of dead-ending signup.
  return "";
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?:\+\d{1,3}[\s-]?)?(?:\(?\d{1,4}\)?[\s-]?){2,5}\d{2,4}/g;

export function redactContactInText(text: string): string {
  return text.replace(EMAIL_RE, "[email hidden]").replace(PHONE_RE, (m) =>
    m.replace(/\D/g, "").length >= 9 ? "[phone hidden]" : m
  );
}

export function wrapPreviewLine(line: string, maxChars = 72): string[] {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > maxChars) { out.push(cur); cur = w; }
    else cur = cur ? cur + " " + w : w;
  }
  if (cur) out.push(cur);
  return out;
}

/** Public preview PDF for non-PDF CVs: readable full page, phone/email hidden only. */
export async function buildTextPreviewPdf(text: string, name: string): Promise<File> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const lines = redactContactInText(text).split("\n");
  let page = doc.addPage([595, 842]);
  let y = 792;
  let first = true;
  for (const raw of lines) {
    const trimmed = raw.trim();
    const isHeading = trimmed.length > 2 && trimmed.length <= 48 &&
      trimmed === trimmed.toUpperCase() && /[A-ZÀ-Þ]/.test(trimmed);
    for (const line of wrapPreviewLine(raw)) {
      const size = first && line ? 20 : isHeading ? 13 : 12;
      const leading = first && line ? 28 : isHeading ? 22 : 17;
      if (y < 56) { page = doc.addPage([595, 842]); y = 792; }
      const safe = line.replace(/[^\x20-\x7EÀ-ÿ]/g, " ").trim();
      if (safe) page.drawText(safe, { x: 48, y, size, font: first || isHeading ? bold : font, color: rgb(0.08,0.1,0.16) });
      y -= leading;
      if (safe) first = false;
    }
    if (!trimmed) y -= 6;
  }
  const bytes = await doc.save();
  return new File([bytes as BlobPart], name.replace(/\.[^.]+$/, "") + "-preview.pdf", {
    type: "application/pdf",
  });
}
