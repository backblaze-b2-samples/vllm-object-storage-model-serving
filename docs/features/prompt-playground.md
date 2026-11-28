<!-- last_verified: 2026-11-28 -->
# Feature: Prompt Playground

## Purpose
Send a prompt through vLLM's OpenAI-compatible API and show which revision, loaded from which B2 prefix, produced the answer.

## Used By
- UI: `/serving` (prompt playground card), dashboard "Last prompt" card
- API: `POST /serving/completions`
- CLI: `make prompt PROMPT="..."`

## Core Functions
- `services/api/app/service/prompt.py`: `send_prompt()`
- `services/api/app/repo/vllm_client.py`: `chat_completion()`
- `apps/web/src/components/serving/prompt-playground.tsx`
- `apps/web/src/lib/settings-schema.ts`: `promptSchema`
- `apps/web/src/lib/prompt-preferences.ts`: Settings defaults and the last answered prompt (this browser)

## Canonical Files
- `services/api/app/service/prompt.py`
- `apps/web/src/components/serving/prompt-playground.tsx`

## Inputs
- `prompt`: 1-4000 characters (`Textarea`)
- `max_tokens`: 16, 32, 64 or 128 (`Select`, default from Settings, 64)
- `temperature`: 0.0 or 0.7 (`RadioGroup`, default from Settings, 0.0)

## Outputs
- `PromptResult`: text, finish reason, token counts, latency, and the answering `model`, `revision`, `source_revision` and `loaded_root`
- Side effect (browser only): the last prompt is stored in `localStorage` for the dashboard

## Flow
- The form is enabled only when the server is `ready`
- The API sends one chat completion to vLLM with the served model name and returns the session's revision with the text

## Edge Cases
- Not ready -> 409 `not_ready`
- vLLM error or timeout -> 502 `vllm_error`
- Values outside the option sets -> 422 from the API, blocked earlier by the form schema

## UX States
- Disabled with a hint until ready; "Generating..." while pending; answer with its revision; inline error

## Verification
- Test files: `services/api/tests/test_serving_state.py` (prompt route), `apps/web/src/lib/settings-schema.test.ts`, `apps/web/src/lib/prompt-preferences.test.ts`, `apps/web/e2e/revisions.spec.ts`
- Required cases: answer carries the answering revision, 409 when not ready, 422 on an unsupported max_tokens
- Focused verify command: `pnpm test:api && pnpm test:web`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `make test` (two real completions, one per revision)
- Pass criteria: tests green; `make test` gets non-empty text from both revisions

## Related Docs
- [README.md](../../README.md)
- [Model Serving](model-serving.md)
- [docs/app-workflows.md](../app-workflows.md)
