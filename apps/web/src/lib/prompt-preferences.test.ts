// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  LAST_PROMPT_STORAGE_KEY,
  loadLastPrompt,
  loadPromptPreferences,
  PROMPT_PREFERENCES_DEFAULTS,
  PROMPT_PREFERENCES_STORAGE_KEY,
  saveLastPrompt,
  savePromptPreferences,
} from "@/lib/prompt-preferences";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

describe("prompt preferences", () => {
  beforeEach(() => {
    (globalThis as { window?: unknown }).window = { localStorage: new MemoryStorage() };
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it("namespaces storage keys by the app slug", () => {
    expect(PROMPT_PREFERENCES_STORAGE_KEY).toBe(
      "vllm-object-storage-model-serving-prompt-defaults",
    );
    expect(LAST_PROMPT_STORAGE_KEY).toBe("vllm-object-storage-model-serving-last-prompt");
  });

  it("round-trips valid defaults and rejects unknown options", () => {
    expect(loadPromptPreferences()).toEqual(PROMPT_PREFERENCES_DEFAULTS);
    savePromptPreferences({ defaultMaxTokens: "128", defaultTemperature: "0.7" });
    expect(loadPromptPreferences()).toEqual({
      defaultMaxTokens: "128",
      defaultTemperature: "0.7",
    });
    window.localStorage.setItem(
      PROMPT_PREFERENCES_STORAGE_KEY,
      JSON.stringify({ defaultMaxTokens: "999", defaultTemperature: 2 }),
    );
    expect(loadPromptPreferences()).toEqual(PROMPT_PREFERENCES_DEFAULTS);
  });

  it("tolerates corrupt storage", () => {
    window.localStorage.setItem(PROMPT_PREFERENCES_STORAGE_KEY, "{not json");
    expect(loadPromptPreferences()).toEqual(PROMPT_PREFERENCES_DEFAULTS);
    window.localStorage.setItem(LAST_PROMPT_STORAGE_KEY, "[]");
    expect(loadLastPrompt()).toBeNull();
  });

  it("stores the last answered prompt", () => {
    const last = {
      prompt: "hi",
      text: "hello",
      model: "m",
      revision: "abc",
      latency_ms: 12,
      answered_at: "2026-11-28T00:00:00Z",
    };
    expect(saveLastPrompt(last)).toBe(true);
    expect(loadLastPrompt()).toEqual(last);
  });

  it("is SSR-safe", () => {
    delete (globalThis as { window?: unknown }).window;
    expect(loadPromptPreferences()).toEqual(PROMPT_PREFERENCES_DEFAULTS);
    expect(saveLastPrompt({} as never)).toBe(false);
  });
});
