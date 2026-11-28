import { describe, expect, it } from "vitest";

import { formatTextPreview, isTextPreviewable } from "@/lib/text-preview";

describe("isTextPreviewable", () => {
  it("accepts JSON and text types", () => {
    expect(isTextPreviewable("application/json")).toBe(true);
    expect(isTextPreviewable("application/json; charset=utf-8")).toBe(true);
    expect(isTextPreviewable("text/markdown")).toBe(true);
    expect(isTextPreviewable("text/plain")).toBe(true);
    expect(isTextPreviewable("application/vnd.api+json")).toBe(true);
  });

  it("rejects binary types", () => {
    expect(isTextPreviewable("application/octet-stream")).toBe(false);
    expect(isTextPreviewable("image/png")).toBe(false);
    expect(isTextPreviewable("application/pdf")).toBe(false);
    expect(isTextPreviewable(undefined)).toBe(false);
  });
});

describe("formatTextPreview", () => {
  it("pretty-prints complete JSON", () => {
    expect(formatTextPreview('{"a":1}', "application/json", false)).toBe('{\n  "a": 1\n}');
  });

  it("leaves truncated JSON, invalid JSON and other text untouched", () => {
    expect(formatTextPreview('{"a":', "application/json", true)).toBe('{"a":');
    expect(formatTextPreview("not json", "application/json", false)).toBe("not json");
    expect(formatTextPreview('{"a":1}', "text/plain", false)).toBe('{"a":1}');
  });
});
