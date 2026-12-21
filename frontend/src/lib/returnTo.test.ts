import { describe, expect, it } from "vitest";
import { getSafeReturnPath } from "./returnTo";

describe("getSafeReturnPath", () => {
  it("accepts internal paths", () => {
    expect(getSafeReturnPath("/")).toBe("/");
    expect(getSafeReturnPath("/settings")).toBe("/settings");
    expect(getSafeReturnPath("/settings?tab=keys#top")).toBe("/settings?tab=keys#top");
  });

  it("rejects external, protocol-relative and non-string values", () => {
    expect(getSafeReturnPath("https://evil.example")).toBe("/");
    expect(getSafeReturnPath("//evil.example/path")).toBe("/");
    expect(getSafeReturnPath("settings")).toBe("/");
    expect(getSafeReturnPath(undefined)).toBe("/");
    expect(getSafeReturnPath(null)).toBe("/");
    expect(getSafeReturnPath(42)).toBe("/");
  });
});
