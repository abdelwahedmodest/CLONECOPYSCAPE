const { PDFParse } = require("pdf-parse");
const AdmZip = require("adm-zip");

const SUPPORTED_ENCODINGS = new Set(["utf-8", "utf8", "iso-8859-1", "latin1", "windows-1251"]);

function normalizeIanaEncoding(enc) {
  if (!enc) return "utf-8";
  const lower = String(enc).trim().toLowerCase();
  if (lower === "utf8") return "utf-8";
  if (lower === "latin1") return "iso-8859-1";
  if (SUPPORTED_ENCODINGS.has(lower)) return lower;
  return "utf-8";
}

function decodeBufferWithIana(buffer, ianaEncoding = "UTF-8") {
  const enc = normalizeIanaEncoding(ianaEncoding);
  try {
    const decoder = new TextDecoder(enc);
    return decoder.decode(buffer);
  } catch {
    return buffer.toString("utf8");
  }
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractTextFromHtml(html) {
  const raw = String(html || "");
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim()) : "";

  const cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|br|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const text = decodeHtmlEntities(cleaned)
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();

  return { title, text };
}

function normalizeUrl(input) {
  let u = String(input || "").trim();
  if (!u) throw new Error("Empty URL provided.");
  if (!/^https?:\/\//i.test(u)) {
    u = "https://" + u;
  }
  const parsed = new URL(u);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only HTTP and HTTPS URLs are supported.");
  }
  return parsed.toString();
}

async function extractFromUrl(rawUrl, realm) {
  const url = normalizeUrl(rawUrl);

  // Check local Realm corpus first (allows deterministic testing and offline resilience)
  if (realm) {
    const normalizedNoTrailing = url.replace(/\/+$/, "").toLowerCase();
    const candidates = realm.objects("IndexedDocument");
    for (const doc of candidates) {
      const docUrl = String(doc.url || "").replace(/\/+$/, "").toLowerCase();
      if (docUrl === normalizedNoTrailing || docUrl.replace(/^http:/, "https:") === normalizedNoTrailing.replace(/^http:/, "https:")) {
        return {
          url: doc.url,
          title: doc.title,
          text: doc.content,
          source: "local_index",
        };
      }
    }
  }

  // Fetch live public web page
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: {
      "User-Agent": "CopyscapeCloneBot/1.0 (+https://localhost)",
      Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
    },
  });

  if (!res.ok) {
    throw new Error(`Could not fetch URL (${res.status} ${res.statusText}).`);
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const buf = Buffer.from(await res.arrayBuffer());

  if (contentType.includes("application/pdf")) {
    const parser = new PDFParse({ data: buf });
    try {
      const parsed = await parser.getText();
      return { url, title: url, text: (parsed.text || "").trim(), source: "live_pdf" };
    } finally {
      await parser.destroy();
    }
  }

  const html = buf.toString("utf8");
  if (contentType.includes("text/plain")) {
    return { url, title: url, text: html.trim(), source: "live_text" };
  }

  const { title, text } = extractTextFromHtml(html);
  if (!text) {
    throw new Error("No extractable text found at the target URL.");
  }
  return { url, title: title || url, text, source: "live_html" };
}

async function extractFromFile(buffer, originalName = "", mimetype = "") {
  const lower = String(originalName || "").toLowerCase();

  if (lower.endsWith(".pdf") || mimetype === "application/pdf") {
    const parser = new PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      return {
        title: originalName || "Uploaded PDF",
        text: String(res.text || "").trim(),
      };
    } finally {
      await parser.destroy();
    }
  }

  if (
    lower.endsWith(".docx") ||
    mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const zip = new AdmZip(buffer);
    const docEntry = zip.getEntry("word/document.xml");
    if (!docEntry) {
      throw new Error("Invalid Word (.docx) file: missing word/document.xml.");
    }
    const xml = docEntry.getData().toString("utf8");
    const text = decodeHtmlEntities(
      xml
        .replace(/<\/w:p>/g, "\n")
        .replace(/<w:tab\/>/g, " ")
        .replace(/<[^>]+>/g, "")
    )
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n+/g, "\n\n")
      .trim();
    return {
      title: originalName || "Uploaded Word Document",
      text,
    };
  }

  if (lower.endsWith(".html") || lower.endsWith(".htm") || mimetype.includes("text/html")) {
    const { title, text } = extractTextFromHtml(buffer.toString("utf8"));
    return { title: title || originalName, text };
  }

  // Fallback plain text (.txt, .md, etc.)
  return {
    title: originalName || "Uploaded Text",
    text: buffer.toString("utf8").trim(),
  };
}

module.exports = {
  normalizeIanaEncoding,
  decodeBufferWithIana,
  extractTextFromHtml,
  normalizeUrl,
  extractFromUrl,
  extractFromFile,
};
