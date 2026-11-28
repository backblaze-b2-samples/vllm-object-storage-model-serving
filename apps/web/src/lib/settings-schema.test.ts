import { describe, expect, it } from "vitest";

import { promptSchema, settingsSchema } from "@/lib/settings-schema";

describe("settingsSchema", () => {
  it("accepts a theme and prompt defaults from the option sets", () => {
    expect(
      settingsSchema.safeParse({
        theme: "dark",
        defaultMaxTokens: "64",
        defaultTemperature: "0.0",
      }).success,
    ).toBe(true);
  });

  it("rejects values outside the option sets", () => {
    expect(
      settingsSchema.safeParse({ theme: "dark", defaultMaxTokens: "50", defaultTemperature: "0.0" })
        .success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({ theme: "neon", defaultMaxTokens: "64", defaultTemperature: "0.0" })
        .success,
    ).toBe(false);
  });
});

describe("promptSchema", () => {
  it("requires a non-blank prompt", () => {
    const base = { max_tokens: "64", temperature: "0.0" };
    expect(promptSchema.safeParse({ ...base, prompt: "   " }).success).toBe(false);
    expect(promptSchema.safeParse({ ...base, prompt: "Hello" }).success).toBe(true);
  });

  it("only allows the API's max_tokens and temperature values", () => {
    expect(promptSchema.safeParse({ prompt: "x", max_tokens: "100", temperature: "0.0" }).success).toBe(false);
    expect(promptSchema.safeParse({ prompt: "x", max_tokens: "16", temperature: "1.0" }).success).toBe(false);
  });
});
