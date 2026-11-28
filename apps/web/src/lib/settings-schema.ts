import { z } from "zod";

import { MAX_TOKENS_OPTIONS, TEMPERATURE_OPTIONS } from "@/lib/prompt-preferences";
import { THEME_OPTIONS } from "@/lib/theme-preference";

/**
 * Validation for the Settings form (`components/settings/settings-form.tsx`):
 * the theme (applied for real by next-themes) and the prompt playground
 * defaults (stored in this browser). See `docs/features/settings.md`.
 */
export const settingsSchema = z.object({
  theme: z.enum(THEME_OPTIONS),
  defaultMaxTokens: z.enum(MAX_TOKENS_OPTIONS),
  defaultTemperature: z.enum(TEMPERATURE_OPTIONS),
});

export type SettingsValues = z.infer<typeof settingsSchema>;

/**
 * Validation for the prompt form on /serving. max_tokens and temperature are
 * finite option sets, matching the API's PromptRequest literals.
 */
export const promptSchema = z.object({
  prompt: z.string().trim().min(1, "Enter a prompt").max(4000, "4000 characters at most"),
  max_tokens: z.enum(MAX_TOKENS_OPTIONS),
  temperature: z.enum(TEMPERATURE_OPTIONS),
});

export type PromptValues = z.infer<typeof promptSchema>;
