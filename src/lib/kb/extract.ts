import "server-only";
import type { FileExt } from "./file-types";

export class ExtractionError extends Error {}

const startsWith = (bytes: Uint8Array, sig: number[]) => sig.every((b, i) => bytes[i] === b);

/**
 * Turn an uploaded file into plain text. The content is checked against its
 * claimed type first, so a renamed executable isn't parsed as a PDF.
 */
export async function extractText(bytes: Uint8Array, ext: FileExt): Promise<string> {
  switch (ext) {
    case "pdf": {
      if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) throw new ExtractionError("This file isn't a valid PDF.");
      const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
      try {
        const pdf = await getDocumentProxy(bytes);
        const { text } = await pdfText(pdf, { mergePages: true });
        return normalise(text);
      } catch {
        throw new ExtractionError("We couldn't read this PDF. It may be encrypted or damaged.");
      }
    }
    case "docx": {
      if (!startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) throw new ExtractionError("This file isn't a valid Word document.");
      const mammoth = await import("mammoth");
      try {
        const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
        return normalise(value);
      } catch {
        throw new ExtractionError("We couldn't read this Word document. It may be damaged.");
      }
    }
    case "txt":
    case "md":
    case "csv": {
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        // Not UTF-8: fall back to Windows-1252, common for older CSV exports.
        text = new TextDecoder("windows-1252").decode(bytes);
      }
      if (text.includes("\u0000")) throw new ExtractionError("This file looks binary, not text.");
      return normalise(text.replace(/^﻿/, ""));
    }
  }
}

function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
