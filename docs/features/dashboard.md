<!-- last_verified: 2026-11-28 -->
# Feature: Dashboard

## Purpose
At a glance: how many models and revisions are on B2, how many bytes they hold, what vLLM is serving right now, and the last answered prompt.

## Used By
- UI: `/` page
- API: `GET /models`, `GET /revisions`, `GET /serving`

## Core Functions
- `apps/web/src/components/dashboard/stats-cards.tsx`: Models, Revisions, Stored on B2, Serving (state badge, with a spinner while starting, and `model@revision`); the Recent revisions badge reads "Starting" until vLLM is ready, then "Serving"
- The tiles count what B2 holds now, so a revision mid-upload is already counted; while one is, the Revisions tile reads "incl. 1 still publishing" and Stored on B2 names the bytes uploaded so far. Its Recent revisions row is the same `PublishingRow` the Revisions list shows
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
- No complete revision -> the primary CTA is "Publish a revision" (`/revisions?publish=1`, opens the dialog), with Open Serving secondary; once one exists Open Serving is primary (`components/dashboard/dashboard-actions.tsx`)
- No revisions -> empty table with the publish hint; no prompt yet -> link to Serving
- API unavailable -> error state with retry (the Serving card says it could not read the status)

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
