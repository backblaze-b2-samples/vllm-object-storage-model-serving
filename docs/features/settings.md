<!-- last_verified: 2026-11-28 -->
# Feature: Settings

## Purpose
Theme, prompt playground defaults, and a read-only view of the server's serving configuration.

## Used By
- UI: `/settings`
- API: `GET /settings/server`

## Core Functions
- `apps/web/src/components/settings/settings-form.tsx`: theme `RadioGroup`, default max tokens `Select`, default temperature `RadioGroup`
- `apps/web/src/components/settings/server-config-card.tsx`: models root, runtime, image, port, vLLM and streamer versions, whether a read-only serving key is configured, attribution token
- `apps/web/src/lib/settings-schema.ts`, `apps/web/src/lib/prompt-preferences.ts`, `apps/web/src/lib/theme-preference.ts`
- `services/api/app/service/serving.py`: `server_config()`

## Canonical Files
- `apps/web/src/components/settings/settings-form.tsx`

## Inputs
- `theme`: light, dark, system
- `defaultMaxTokens`: 16, 32, 64, 128 (default 64)
- `defaultTemperature`: 0.0, 0.7 (default 0.0)

## Outputs
- Theme applied and stored by `next-themes`
- Prompt defaults stored in `localStorage` under `vllm-object-storage-model-serving-prompt-defaults`; they prefill the prompt form on `/serving`
- Storage: no server-side preferences store; serving configuration is the API's environment and is read-only here

## Flow
- Hydrate from `next-themes` and `localStorage` once on the client; save applies the theme and stores the defaults

## Edge Cases
- Storage blocked -> theme still applies, a warning toast says the defaults did not persist
- Upload key used for serving -> the Server card shows "upload key (set a read-only key)"

## UX States
- Loading skeleton for the Server card; error with retry

## Verification
- Test files: `apps/web/src/lib/settings-schema.test.ts`, `apps/web/src/lib/prompt-preferences.test.ts`, `apps/web/src/lib/theme-preference.test.ts`, `services/api/tests/test_library.py` (`/settings/server`)
- Focused verify command: `pnpm test:web`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `pnpm verify:full`
- Pass criteria: tests green

## Related Docs
- [Prompt Playground](prompt-playground.md)
- [App Workflows](../app-workflows.md)
