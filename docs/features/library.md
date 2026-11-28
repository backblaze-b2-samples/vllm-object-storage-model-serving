<!-- last_verified: 2026-11-28 -->
# Feature: Library

## Purpose
An asset explorer scoped to `MODELS_ROOT`: every published file grouped by model and revision, with each revision's manifest status, so a reader sees exactly what is servable.

## Used By
- UI: `/library`
- API: `GET /library?model=&revision=`, `GET /files-by-key/download?key=` (per-file download)

## Core Functions
- `services/api/app/service/library.py`: `library_entries()`, `_group_by_revision()`
- `services/api/app/types/model_keys.py`: `classify_file()` (`weights`, `config`, `tokenizer`, `manifest`, `license`, `other`)
- `apps/web/src/components/library/library-browser.tsx`: `groupLibrary()` and the grouped list

## Canonical Files
- `services/api/app/service/library.py`
- `apps/web/src/components/library/library-browser.tsx`

## Inputs
- Optional `model` and `revision` filters

## Outputs
- `LibraryEntry[]`: key, model, revision, path, kind, size, last modified

## Flow
- List every object under `MODELS_ROOT` per model prefix (read-only client), keep keys of the form `<model>/<40-hex>/<path>`, classify each file
- The web groups model -> revision -> files, flags revisions without `b2-manifest.json` as incomplete, and links each revision to its detail page (verify, serve, delete)

## Edge Cases
- Objects under `MODELS_ROOT` that do not match the layout (bad slug, non-hex revision) are ignored here and stay visible in the [bucket explorer](file-browser.md)
- Interrupted publish -> revision shown with "no manifest (incomplete)"

## UX States
- Empty: "The library is empty"; Loading: skeleton; Error: retry

## Verification
- Test files: `services/api/tests/test_library.py`
- Required cases: grouping and classification, incomplete revision detection, route filters
- Focused verify command: `pnpm test:api`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `pnpm verify:full`
- Pass criteria: tests green

## Related Docs
- [Model Publishing](model-publishing.md)
- [File Browser](file-browser.md)
- [docs/app-workflows.md](../app-workflows.md)
