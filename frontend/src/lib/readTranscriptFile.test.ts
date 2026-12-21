import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, UploadError, readTranscriptFile } from "./readTranscriptFile";

function makeFile(parts: BlobPart[], name: string): File {
  return new File(parts, name, { type: "text/plain" });
}

describe("readTranscriptFile", () => {
  it("reads .txt and .md files case-insensitively", async () => {
    await expect(readTranscriptFile(makeFile(["hello"], "notes.txt"), 100)).resolves.toBe("hello");
    await expect(readTranscriptFile(makeFile(["# Notes"], "NOTES.MD"), 100)).resolves.toBe("# Notes");
  });

  it("strips a leading UTF-8 BOM", async () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]);
    await expect(readTranscriptFile(makeFile([bytes], "bom.txt"), 100)).resolves.toBe("hi");
  });

  it("rejects unsupported extensions", async () => {
    await expect(readTranscriptFile(makeFile(["hi"], "notes.pdf"), 100)).rejects.toMatchObject({
      reason: "extension",
    });
    await expect(readTranscriptFile(makeFile(["hi"], "notes.txt.exe"), 100)).rejects.toBeInstanceOf(
      UploadError,
    );
  });

  it("rejects files larger than 256 KB", async () => {
    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    oversized.fill(0x61);
    await expect(readTranscriptFile(makeFile([oversized], "big.txt"), 1_000_000)).rejects.toMatchObject({
      reason: "size",
    });
  });

  it("rejects NUL bytes as binary", async () => {
    const bytes = new Uint8Array([0x61, 0x00, 0x62]);
    await expect(readTranscriptFile(makeFile([bytes], "binary.txt"), 100)).rejects.toMatchObject({
      reason: "binary",
    });
  });

  it("rejects invalid UTF-8", async () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0xfd]);
    await expect(readTranscriptFile(makeFile([bytes], "bad.txt"), 100)).rejects.toMatchObject({
      reason: "encoding",
    });
  });

  it("rejects decoded text over the character limit", async () => {
    await expect(readTranscriptFile(makeFile(["abcdef"], "long.txt"), 5)).rejects.toMatchObject({
      reason: "tooLong",
      maxInputChars: 5,
    });
  });

  it("allows text exactly at the limit and empty files", async () => {
    await expect(readTranscriptFile(makeFile(["abcde"], "exact.txt"), 5)).resolves.toBe("abcde");
    await expect(readTranscriptFile(makeFile([""], "empty.txt"), 5)).resolves.toBe("");
  });
});
