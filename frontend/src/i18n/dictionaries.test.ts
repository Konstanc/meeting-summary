import { describe, expect, it } from "vitest";
import { API_ERROR_CODES } from "@meeting-summary/shared";
import { en } from "./en";
import { ru } from "./ru";

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key),
  );
}

function flattenValues(value: unknown, prefix = ""): Array<[string, unknown]> {
  if (typeof value !== "object" || value === null) return [[prefix, value]];
  return Object.entries(value).flatMap(([key, child]) =>
    flattenValues(child, prefix ? `${prefix}.${key}` : key),
  );
}

describe("i18n dictionaries", () => {
  it("has identical key sets in en and ru", () => {
    expect(flattenKeys(ru).sort()).toEqual(flattenKeys(en).sort());
  });

  it("has non-empty strings for every leaf in both locales", () => {
    for (const dictionary of [en, ru]) {
      for (const [key, value] of flattenValues(dictionary)) {
        expect(typeof value, key).toBe("string");
        expect((value as string).trim().length, key).toBeGreaterThan(0);
      }
    }
  });

  it("localizes every API and client-only error code", () => {
    const codes = [...API_ERROR_CODES, "NETWORK_ERROR", "UNKNOWN_ERROR"];
    const enCodes = en.errors.codes as Record<string, string>;
    const ruCodes = ru.errors.codes as Record<string, string>;
    for (const code of codes) {
      expect(enCodes[code], `en ${code}`).toBeTruthy();
      expect(ruCodes[code], `ru ${code}`).toBeTruthy();
    }
  });

  it("localizes key UI strings in both languages", () => {
    expect(en.common.appName).toBe("Recap & Tasks");
    expect(ru.common.appName).toBe("Итоги и задачи");
    expect(en.result.summaryHeading).toBe("Meeting Summary");
    expect(en.result.tasksHeading).toBe("Tasks");
    expect(ru.result.tasksHeading).toBe("Задачи");
    expect(en.result.noTasks).toContain("No tasks");
    expect(ru.result.noTasks).toContain("Задачи");
    expect(en.auth.usernameHelper).toContain("3–254 characters");
    expect(ru.auth.usernameHelper).toContain("От 3 до 254");
  });
});
