<!-- last_verified: 2026-11-28 -->
# Feature: Model Publishing

## Purpose
Copy an open model at an exact source commit into its own Backblaze B2 prefix with a SHA-256 manifest, so a served revision is always a known, verifiable set of files.

## Used By
- UI: `/revisions` ("Publish revision" dialog, "Publish demo revisions" button, per-row Serve), `/revisions?publish=1` (opens the dialog; the dashboard CTA), the header "Publishing… N%" chip, `/revisions/[model]/[revision]` (verify, delete)
- API: `POST /sources/inspect`, `POST /revisions` (202), `GET /publish-jobs` (recent jobs, newest first), `GET /publish-jobs/{job_id}`, `GET /revisions`, `GET /revisions/{model}/{revision}`, `POST /revisions/{model}/{revision}/verify`, `DELETE /revisions/{model}/{revision}?confirm=<short>`
- CLI: `make publish`, `make verify-revision`, `cli.py select`

## Core Functions
- `services/api/app/service/publish.py`: `inspect_source()`, `check_publishable()`, `publish()` (the safety sequence), `is_included()` (which source files are published)
- `services/api/app/service/publish_jobs.py`: in-process background jobs and progress
- `services/api/app/service/revisions.py`: `verify_revision()` (streamed sha256 re-read), `delete_revision()` (prefix-scoped, manifest first)
- `services/api/app/service/library.py`: `read_manifest()`, `list_revisions()`, `get_revision()`
- `services/api/app/repo/hf_source.py`: Hugging Face `model_info` and `snapshot_download` at a pinned commit; `download(on_progress=...)` forwards the Hub's own byte and file counters (a silent `tqdm_class`), because Xet writes each file outside the target folder until it is complete
- `apps/web/src/lib/queries.ts`: `usePublishJobs()` (polls every 1s while a job runs, 10s otherwise; refreshes revisions, models and the Library when a job finishes). It is the only publish-progress poll: the dialog reads its job from that list (`usePublishJobFromList()`), and the API counts these polls in its `status` rate-limit tier
- `apps/web/src/components/layout/publish-activity.tsx`: header chip while a job runs, toast when it finishes
- `services/api/app/repo/model_store.py`: managed multipart `upload_file`, `put_json`, `head_size`, `stream_sha256`, `delete_keys`
- `services/api/app/types/model_keys.py`: slug, 40-hex revision and file-path validation; every key is built here

## Canonical Files
- Safety sequence: `services/api/app/service/publish.py`
- Key layout and validation: `services/api/app/types/model_keys.py`

## Inputs
- `repo_id`: `owner/name` of a public Hugging Face model repo
- `revision`: a commit (the form requires the full 40-hex hash; the API resolves a branch to its commit)
- `model`: optional slug, default derived from the repo id (`smollm2-135m-instruct`)
- `force`: replace an existing manifest (default off)

## Outputs
- B2 objects under `<MODELS_ROOT><model>/<revision>/`: the source files, layout preserved, then `b2-manifest.json`
- `PublishJob` with state `queued -> downloading -> uploading -> verifying -> succeeded | failed`, files and bytes done for the current stage (download counters advance as the Hub writes bytes; upload counters restart at 0)
- `VerifyResult` per file: expected vs actual sha256 and size

## Flow
- Inspect: resolve the commit, read the model card license, list files; reasons block publishing (no config, no `*.safetensors`, no tokenizer, no license)
- Download only the included files into a temp dir under `.local/staging/`
- Hash every file locally (sha256)
- Upload every file with boto3's managed multipart transfer (64 MiB parts)
- `head_object` each key and compare its size with the local file
- Write `b2-manifest.json` LAST; then delete the temp dir (also on failure)
- A forced republish deletes the old manifest first, so the prefix reads "incomplete" while its files are replaced

## Edge Cases
- Manifest already exists -> 409 `manifest_exists` unless `force`
- Missing config, tokenizer or weights, or no license -> 422 `not_publishable` with the reasons
- Pickle-capable weights (`*.bin`, `*.pt`, `*.pth`, `*.ckpt`, `*.gguf`) and nested folders (`onnx/`, `runs/`) are never published
- Upload or size check fails mid-way -> job `failed`, no manifest, prefix shown as "Incomplete"
- Delete of the served revision -> 409 `delete_refused`; wrong confirmation -> 409
- Unknown source or commit -> 404 `source_not_found`

## UX States
- Empty: "No model revisions yet" with the demo publish action
- Form: opens prefilled with the recommended demo revision (SmolLM2 at the first pinned commit not yet published, commit A when neither or both are); placeholders read "e.g. …"
- Already published: when the form's model@commit already has a manifest (and Replace is off), the form says so before submit (inspect reads "Already published"), Publish is disabled, and the panel offers Open revision, Serve this revision (or Open Serving if it is already served) and "Use demo commit B" when that one is unpublished (`alreadyPublishedRevision()` / `publishDefaults()` in `apps/web/src/lib/publish-schema.ts`)
- Running: the dialog shows a spinner on every non-terminal stage plus bytes and files; it can be closed ("publishing continues in the background"), and reopening it, or reloading, picks the running job back up. The dialog shows the stage, its own % and the whole-publish % ("Uploading to B2 · 17% · 58% overall"); the Revisions list and the header chip show the whole-publish % ("Publishing… 58% overall"). A dialog showing a job keeps showing it through its end: "Published" with Open revision and Serve this revision, or "Failed" with the error, until the user closes it or picks "Publish another". The Revisions list and the Dashboard show a running publish as the same row (`PublishingRow` in `components/revisions/revisions-table.tsx`: files done/total and the size of the whole publish, from the job), never "Incomplete", whether or not its prefix is listed on B2 yet, and refresh themselves when the job ends; a toast reports success or failure
- Loading: skeleton table
- Error: inline reasons from inspect, toast for refusals, failed job error text

## Verification
- Test files: `services/api/tests/test_publish_order.py`, `services/api/tests/test_manifest.py`, `services/api/tests/test_library.py`, `apps/web/src/lib/publish-schema.test.ts`, `apps/web/src/lib/revision-format.test.ts` (job tracking, overall progress)
- Required cases: manifest last, failure leaves no manifest, 409 on existing manifest, pickle files excluded, 422 on missing files or license, temp dir removed, tampered file fails verify
- Focused verify command: `pnpm test:api`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `make test` (real B2 publish of both fixtures, then sha256 re-read)
- Pass criteria: offline tests green; `make test` verifies every published file against its manifest

## Related Docs
- [README.md](../../README.md)
- [ARCHITECTURE.md](../../ARCHITECTURE.md)
- [docs/app-workflows.md](../app-workflows.md)
- [Model Serving](model-serving.md)
