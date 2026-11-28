<!-- last_verified: 2026-11-28 -->
# Feature: Model Publishing

## Purpose
Copy an open model at an exact source commit into its own Backblaze B2 prefix with a SHA-256 manifest, so a served revision is always a known, verifiable set of files.

## Used By
- UI: `/revisions` ("Publish revision" dialog, "Publish demo revisions" button), `/revisions/[model]/[revision]` (verify, delete)
- API: `POST /sources/inspect`, `POST /revisions` (202), `GET /publish-jobs/{job_id}`, `GET /revisions`, `GET /revisions/{model}/{revision}`, `POST /revisions/{model}/{revision}/verify`, `DELETE /revisions/{model}/{revision}?confirm=<short>`
- CLI: `make publish`, `make verify-revision`, `cli.py select`

## Core Functions
- `services/api/app/service/publish.py`: `inspect_source()`, `check_publishable()`, `publish()` (the safety sequence), `is_included()` (which source files are published)
- `services/api/app/service/publish_jobs.py`: in-process background jobs and progress
- `services/api/app/service/revisions.py`: `verify_revision()` (streamed sha256 re-read), `delete_revision()` (prefix-scoped, manifest first)
- `services/api/app/service/library.py`: `read_manifest()`, `list_revisions()`, `get_revision()`
- `services/api/app/repo/hf_source.py`: Hugging Face `model_info` and `snapshot_download` at a pinned commit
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
- `PublishJob` with state `queued -> downloading -> uploading -> verifying -> succeeded | failed`, files and bytes done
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
- Loading: skeleton table; publish dialog shows live progress (bytes and files)
- Error: inline reasons from inspect, toast for refusals, failed job error text

## Verification
- Test files: `services/api/tests/test_publish_order.py`, `services/api/tests/test_manifest.py`, `services/api/tests/test_library.py`, `apps/web/src/lib/publish-schema.test.ts`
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
