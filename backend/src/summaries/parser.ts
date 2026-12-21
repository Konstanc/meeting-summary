import { z } from "zod";
import type { SummaryTask } from "@meeting-summary/shared";
import { normalizeDetectedLanguage } from "./language";

export class InvalidOutputError extends Error {
  constructor() {
    super("AI response did not match the expected schema");
    this.name = "InvalidOutputError";
  }
}

export interface ParsedSummaryOutput {
  summary: string;
  tasks: SummaryTask[];
  detectedLanguage: string;
}

export const MAX_TASKS = 50;

const taskSchema = z.object({
  title: z.string(),
  owner: z.union([z.string(), z.null()]).optional(),
  deadline: z.union([z.string(), z.null()]).optional(),
});

const outputSchema = z.object({
  summary: z.string(),
  tasks: z.array(taskSchema),
  detectedLanguage: z.unknown().optional(),
});

type RawTask = z.infer<typeof taskSchema>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

function normalizeTask(task: RawTask): SummaryTask {
  const title = task.title.trim();
  if (title.length === 0) {
    throw new InvalidOutputError();
  }
  return {
    title,
    owner: normalizeOptionalText(task.owner),
    deadline: normalizeOptionalText(task.deadline),
  };
}

function normalizeOutput(data: z.infer<typeof outputSchema>): ParsedSummaryOutput {
  const summary = data.summary.trim();
  if (summary.length === 0) {
    throw new InvalidOutputError();
  }
  // Validate/normalize all tasks, then cap accepted tasks at 50.
  const normalizedTasks = data.tasks.map(normalizeTask).slice(0, MAX_TASKS);
  return {
    summary,
    tasks: normalizedTasks,
    detectedLanguage: normalizeDetectedLanguage(data.detectedLanguage),
  };
}

/**
 * Finds the matching closing delimiter for `open` at `start`, respecting JSON
 * string literals and backslash escapes. Returns null when unbalanced.
 */
function findMatchingDelimiter(
  text: string,
  start: number,
  open: string,
  close: string,
): number | null {
  if (text[start] !== open) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0) return i;
      if (depth < 0) return null;
    }
  }
  return null;
}

/** Finds the matching closing brace for an object starting at `start`. */
export function findBalancedObjectEnd(text: string, start: number): number | null {
  return findMatchingDelimiter(text, start, "{", "}");
}

/**
 * Returns character ranges of valid JSON arrays found in the text. Only objects
 * that actually lie inside a parseable JSON array wrapper are skipped; an
 * unmatched `[` or bracket-like prose (e.g. `[note: {...}`) is left alone so
 * prose-wrapped single objects still parse.
 */
function findJsonArrayRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== "[") continue;
    const end = findMatchingDelimiter(text, i, "[", "]");
    if (end === null) continue;
    try {
      const parsed = JSON.parse(text.slice(i, end + 1));
      if (Array.isArray(parsed)) {
        ranges.push([i, end]);
        i = end;
      }
    } catch {
      // Not a valid JSON array; keep scanning later brackets/candidates.
    }
  }
  return ranges;
}

/**
 * Tolerant single-JSON-object extractor. Scans balanced `{...}` candidates from
 * left to right (plain JSON, Markdown fences, or prose-wrapped), attempts
 * JSON.parse, and returns the first plain object that parses and passes the Zod
 * schema after normalization. Top-level array wrappers are rejected (no array
 * wrapper support). Never executes code and never merges objects.
 */
export function parseSummaryOutput(raw: string): ParsedSummaryOutput {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new InvalidOutputError();
  }
  const trimmed = raw.trim();
  // A whole response that is valid JSON but not an object (array/primitive)
  // is always invalid, including exact top-level array wrappers.
  try {
    const whole = JSON.parse(trimmed) as unknown;
    if (!isPlainObject(whole)) {
      throw new InvalidOutputError();
    }
  } catch (error) {
    if (error instanceof InvalidOutputError) throw error;
  }
  const arrayRanges = findJsonArrayRanges(raw);
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] !== "{") continue;
    if (arrayRanges.some(([start, end]) => i >= start && i <= end)) continue;
    const end = findBalancedObjectEnd(raw, i);
    if (end === null) continue;
    const candidate = raw.slice(i, end + 1);
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (!isPlainObject(parsed)) continue;
    const validated = outputSchema.safeParse(parsed);
    if (!validated.success) continue;
    // The first schema-valid object is authoritative; normalization failures
    // (e.g. whitespace-only summary/title) still reject the output.
    return normalizeOutput(validated.data);
  }
  throw new InvalidOutputError();
}
