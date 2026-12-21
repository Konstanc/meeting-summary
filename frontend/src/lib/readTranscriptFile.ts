export const MAX_UPLOAD_BYTES = 256 * 1024;

export type UploadErrorReason =
  | "extension"
  | "size"
  | "binary"
  | "encoding"
  | "tooLong"
  | "readFailed";

export class UploadError extends Error {
  readonly reason: UploadErrorReason;
  readonly maxInputChars?: number;

  constructor(reason: UploadErrorReason, maxInputChars?: number) {
    super(reason);
    this.name = "UploadError";
    this.reason = reason;
    this.maxInputChars = maxInputChars;
  }
}

function hasAllowedExtension(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return lower.endsWith(".txt") || lower.endsWith(".md");
}

/**
 * Reads a File as bytes for decoding. Throws the underlying error so the caller
 * maps any read failure to the localized readFailed message.
 */
async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Client-side transcript file reader. Validates extension/size, rejects NUL bytes and
 * invalid UTF-8, strips a leading BOM, and enforces the decoded character limit.
 */
export async function readTranscriptFile(file: File, maxInputChars: number): Promise<string> {
  if (!hasAllowedExtension(file.name)) {
    throw new UploadError("extension");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new UploadError("size");
  }

  let bytes: Uint8Array;
  try {
    bytes = await readFileBytes(file);
  } catch {
    throw new UploadError("readFailed");
  }

  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] === 0) {
      throw new UploadError("binary");
    }
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new UploadError("encoding");
  }

  if (decoded.charCodeAt(0) === 0xfeff) {
    decoded = decoded.slice(1);
  }

  if (decoded.length > maxInputChars) {
    throw new UploadError("tooLong", maxInputChars);
  }

  return decoded;
}
