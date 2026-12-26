/**
 * CV format layer (research 2026-12-25): accept more than PDF.
 * PDF stays the happy path; DOCX/TXT/HTML are extracted here so
 * the same parser + AI pipeline fills the profile. Originals are
 * stored as uploaded; the public preview for non-PDF files is a
 * generated PDF with only phone/email hidden (Muhammad rule).
 */
export type ResumeFileKind = "pdf" | "docx" | "txt" | "html" | "rtf" | "odt" | "image" | "unknown";

export const RESUME_ACCEPT =
  "application/pdf,.pdf,.docx,.odt,.rtf,.txt,.html,.htm,image/jpeg,image/png,.jpg,.jpeg,.png";

export function resumeFileKind(file: { name: string; type: string }): ResumeFileKind {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (name.endsWith(".docx") || file.type.includes("wordprocessingml")) return "docx";
  if (name.endsWith(".odt") || file.type.includes("opendocument.text")) return "odt";
  if (name.endsWith(".rtf") || file.type === "text/rtf" || file.type === "application/rtf") return "rtf";
  if (name.endsWith(".txt") || file.type === "text/plain") return "txt";
  if (name.endsWith(".html") || name.endsWith(".htm") || file.type === "text/html") return "html";
  if (file.type.startsWith("image/") || /\.(jpe?g|png|heic|webp)$/.test(name)) return "image";
  return "unknown";
}

export function isSupportedResumeFile(file: { name: string; type: string }): boolean {
  return resumeFileKind(file) !== "unknown";
}

export const MAX_RESUME_BYTES = 15 * 1024 * 1024;
export function resumeFileError(file: File): string | null {
  if (!isSupportedResumeFile(file)) {
    // Name the format and the fix instead of a generic refusal:
    // legacy .doc and Apple Pages cannot be read reliably here.
    const name = file.name.toLowerCase();
    if (name.endsWith(".doc"))
      return "That is an old Word (.doc) file we cannot read. Please save it as PDF or .docx and upload again.";
    if (name.endsWith(".pages"))
      return "Apple Pages files cannot be read here. Please export it as PDF and upload again.";
    return "Please upload a PDF, Word (.docx), OpenDocument (.odt), RTF, text or photo CV.";
  }
  if (file.size > MAX_RESUME_BYTES) return "That CV file is too large (max 15 MB).";
  if (file.size === 0) return "That file is empty. Please choose your CV again.";
  return null;
}

/** Strip hidden/injected text and GDPR surplus before AI/parse. */
export function sanitizeResumeText(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- Intentional: strips NUL bytes from extracted CV text.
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
      /^\s*(date of birth|geboortedatum|data urodzenia|dob)\s*[:-].*$/gim,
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
    .filter((l, i, a) => l !== a[i - 1])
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

async function readZipParts(
  file: File,
  wanted: RegExp,
): Promise<Record<string, string>> {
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
    if (wanted.test(name)) {
      const raw = method === 8 ? await inflateRaw(data) : data;
      parts[name] = new TextDecoder().decode(raw);
    }
    offset = dataStart + compressedSize;
  }
  return parts;
}

/** Minimal DOCX reader: body + headers/footers (contact lives there). */
export async function extractTextFromDocx(file: File): Promise<string> {
  const xmlParts = await readZipParts(
    file,
    /^word\/(document|header\d*|footer\d*)\.xml$/,
  );
  const parts: Record<string, string> = {};
  for (const [name, xml] of Object.entries(xmlParts)) {
    parts[name] = xmlToText(xml);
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

/** ODT (LibreOffice/OpenOffice): content.xml, tables included. */
export async function extractTextFromOdt(file: File): Promise<string> {
  const parts = await readZipParts(file, /^content\.xml$/);
  const xml = parts["content.xml"] ?? "";
  const text = xml
    .replace(/<text:tab[^>]*\/>/g, " | ")
    .replace(/<text:line-break[^>]*\/>/g, "\n")
    .replace(/<\/text:p>/g, "\n")
    .replace(/<\/text:h>/g, "\n")
    .replace(/<\/table:table-row>/g, "\n")
    .replace(/<\/table:table-cell>/g, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .split("\n")
    .map((l) => l.replace(/\s*\|\s*$/g, "").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .filter((l, i, a) => l !== a[i - 1])
    .join("\n");
  return sanitizeResumeText(text);
}

/**
 * RTF reader: enough of the spec for CVs (paragraphs, tabs,
 * \'hex and \uN escapes, skipping font/color/info groups).
 */
export function rtfToResumeText(rtf: string): string {
  let out = "";
  let i = 0;
  let skipDepth = 0;
  const skipGroups = /^(fonttbl|colortbl|stylesheet|info|pict|object|themedata|colorschememapping|latentstyles|datastore)$/;
  let pendingSkipCheck = false;
  while (i < rtf.length) {
    const ch = rtf[i];
    if (ch === "{") {
      if (skipDepth > 0) skipDepth++;
      pendingSkipCheck = true;
      i++;
      continue;
    }
    if (ch === "}") {
      if (skipDepth > 0) skipDepth--;
      i++;
      continue;
    }
    if (ch === "\\") {
      const rest = rtf.slice(i + 1);
      const hex = rest.match(/^'([0-9a-fA-F]{2})/);
      if (hex) {
        if (!skipDepth)
          out += new TextDecoder("windows-1252").decode(
            new Uint8Array([parseInt(hex[1], 16)]),
          );
        i += 4;
        pendingSkipCheck = false;
        continue;
      }
      const word = rest.match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (word) {
        const name = word[1];
        if (pendingSkipCheck && skipDepth === 0 && skipGroups.test(name)) {
          skipDepth = 1;
        }
        if (!skipDepth) {
          if (name === "par" || name === "line" || name === "row") out += "\n";
          else if (name === "tab" || name === "cell") out += " | ";
          else if (name === "u" && word[2]) {
            let code = parseInt(word[2], 10);
            if (code < 0) code += 65536;
            out += String.fromCharCode(code);
            // Skip the fallback character that follows \uN.
            i += 1 + word[0].length;
            if (rtf[i] && rtf[i] !== "\\" && rtf[i] !== "{" && rtf[i] !== "}")
              i++;
            pendingSkipCheck = false;
            continue;
          }
        }
        i += 1 + word[0].length;
        pendingSkipCheck = false;
        continue;
      }
      // Escaped literal \{ \} \\ or \* destination marker.
      const literal = rest[0];
      if (!skipDepth && (literal === "{" || literal === "}" || literal === "\\"))
        out += literal;
      if (literal === "*" && pendingSkipCheck && skipDepth === 0) {
        // \* marks an ignorable destination; the next control
        // word decides. Keep checking.
        i += 2;
        continue;
      }
      i += 2;
      pendingSkipCheck = false;
      continue;
    }
    if (!skipDepth && ch !== "\r" && ch !== "\n") out += ch;
    pendingSkipCheck = false;
    i++;
  }
  return sanitizeResumeText(
    out
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .filter(Boolean)
      .join("\n"),
  );
}

export async function extractTextFromResumeFile(file: File): Promise<string> {
  const kind = resumeFileKind(file);
  if (kind === "pdf") {
    const { extractTextFromPdf } = await import("@/lib/resumeParse");
    return sanitizeResumeText(await extractTextFromPdf(file));
  }
  if (kind === "docx") return extractTextFromDocx(file);
  if (kind === "odt") return extractTextFromOdt(file);
  if (kind === "rtf") return rtfToResumeText(await readText(file));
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
  return text
    .replace(EMAIL_RE, "[email hidden]")
    .replace(
      /[A-Za-z0-9._%+-]+\s*(?:\[at\]|\(at\)|\sat\s)\s*[A-Za-z0-9-]+(?:\s*(?:\[dot\]|\(dot\)|\sdot\s|\.)\s*[A-Za-z0-9-]+)+/gi,
      "[email hidden]",
    )
    .replace(/(wa\.me\/|api\.whatsapp\.com\/send\?phone=)\+?\d{7,15}/gi, "$1[phone hidden]")
    .replace(PHONE_RE, (m) =>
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
