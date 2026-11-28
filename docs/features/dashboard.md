<!-- last_verified: 2026-11-28 -->
# Feature: Dashboard

## Purpose
At a glance: how many models and revisions are on B2, how many bytes they hold, what vLLM is serving right now, and the last answered prompt.

## Used By
- UI: `/` page
- API: `GET /models`, `GET /revisions`, `GET /serving`

## Core Functions
- `apps/web/src/components/dashboard/stats-cards.tsx`: Models, Revisions, Stored on B2, Serving (state badge and `model@revision`)
- `apps/web/src/components/dashboard/last-prompt-card.tsx`: last prompt from this browser (`useSyncExternalStore` over `localStorage`)
- `apps/web/src/components/revisions/revisions-table.tsx`: the five newest revisions
- `services/api/app/service/library.py`: `list_models()`, `list_revisions()`

## Canonical Files
- `apps/web/src/components/dashboard/stats-cards.tsx`

## Inputs
- None

## Outputs
- Read-only views of the endpoints above

## Flow
- Models and revisions are derived from B2 listings and manifests (no database)
- Serving status polls every 15s, every 2s while starting
- The last prompt is written by the prompt playground and read here; it never leaves the browser

## Edge Cases
- No revisions -> empty table with the publish hint; no prompt yet -> link to Serving
- API unavailable -> error state with retry

## UX States
- Loading skeletons, empty states, populated cards

## Verification
- Test files: `services/api/tests/test_library.py`, `apps/web/src/lib/prompt-preferences.test.ts`, `apps/web/src/lib/revision-format.test.ts`
- Focused verify command: `pnpm test:web`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `pnpm verify:full`
- Pass criteria: tests green

## Related Docs
- [ARCHITECTURE.md](../../ARCHITECTURE.md)
- [App Workflows](../app-workflows.md)
