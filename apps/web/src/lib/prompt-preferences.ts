/**
 * Prompt playground defaults, chosen on the Settings page and stored in this
 * browser only (`localStorage`, namespaced by the app slug). They prefill the
 * prompt form on /serving. The last answered prompt is kept the same way so the
 * dashboard can show it without a server-side history.
 */

import { APP_SLUG } from "@/lib/app-config";

export const MAX_TOKENS_OPTIONS = ["16", "32", "64", "128"] as const;
export const TEMPERATURE_OPTIONS = ["0.0", "0.7"] as const;
export type MaxTokensOption = (typeof MAX_TOKENS_OPTIONS)[number];
export type TemperatureOption = (typeof TEMPERATURE_OPTIONS)[number];

export interface PromptPreferences {
  defaultMaxTokens: MaxTokensOption;
  defaultTemperature: TemperatureOption;
}

export const PROMPT_PREFERENCES_DEFAULTS: PromptPreferences = {
  defaultMaxTokens: "64",
  defaultTemperature: "0.0",
};

export const PROMPT_PREFERENCES_STORAGE_KEY = `${APP_SLUG}-prompt-defaults`;
export const LAST_PROMPT_STORAGE_KEY = `${APP_SLUG}-last-prompt`;

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function readJson(key: string): unknown {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Stored defaults, falling back field by field. SSR-safe. */
export function loadPromptPreferences(): PromptPreferences {
  const stored = readJson(PROMPT_PREFERENCES_STORAGE_KEY);
  const s = (typeof stored === "object" && stored !== null ? stored : {}) as Record<
    string,
    unknown
  >;
  return {
    defaultMaxTokens: oneOf(
      MAX_TOKENS_OPTIONS,
      s.defaultMaxTokens,
      PROMPT_PREFERENCES_DEFAULTS.defaultMaxTokens,
    ),
    defaultTemperature: oneOf(
      TEMPERATURE_OPTIONS,
      s.defaultTemperature,
      PROMPT_PREFERENCES_DEFAULTS.defaultTemperature,
    ),
  };
}

export function savePromptPreferences(values: PromptPreferences): boolean {
  return writeJson(PROMPT_PREFERENCES_STORAGE_KEY, values);
}

export interface LastPrompt {
  prompt: string;
  text: string;
  model: string;
  revision: string;
  latency_ms: number;
  answered_at: string;
}

export function loadLastPrompt(): LastPrompt | null {
  if (typeof window === "undefined") return null;
  try {
    return parseLastPrompt(window.localStorage.getItem(LAST_PROMPT_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Parse a stored last-prompt blob; null for missing, corrupt or partial data. */
export function parseLastPrompt(raw: string | null): LastPrompt | null {
  let s: Partial<LastPrompt> | null;
  try {
    s = raw ? (JSON.parse(raw) as Partial<LastPrompt> | null) : null;
  } catch {
    return null;
  }
  if (!s || typeof s.prompt !== "string" || typeof s.text !== "string") return null;
  return {
    prompt: s.prompt,
    text: s.text,
    model: typeof s.model === "string" ? s.model : "",
    revision: typeof s.revision === "string" ? s.revision : "",
    latency_ms: typeof s.latency_ms === "number" ? s.latency_ms : 0,
    answered_at: typeof s.answered_at === "string" ? s.answered_at : "",
  };
}

export function saveLastPrompt(value: LastPrompt): boolean {
  return writeJson(LAST_PROMPT_STORAGE_KEY, value);
}
