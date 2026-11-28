<!-- last_verified: 2026-11-28 -->
# Architecture

## Components

<!-- gen:begin arch-components -->
Publish an open model at an exact source commit to Backblaze B2 with a SHA-256 manifest, serve it with real vLLM streaming the weights from the B2 prefix through Run:ai Model Streamer, and switch the served revision by changing the prefix and restarting.

- **apps/web/** — Next.js 16, React 19, Tailwind v4, shadcn/ui, TanStack Query, Recharts
  - Model Publishing (`/revisions`) — inspect, publish, verify and delete pinned model revisions
  - Model Serving (`/serving`) — start vLLM from a B2 prefix and switch revisions by restart
  - Prompt Playground (`/serving`) — prompt the OpenAI-compatible API and see which revision answered
  - Library (`/library`) — models, revisions, files and manifests under the models root
  - Bucket Explorer (`/files`) — browse, preview, download and delete any object in the bucket
  - Dashboard (`/`) — models, revisions, stored bytes and serving state
  - Settings (`/settings`) — theme, prompt defaults and read-only server config
- **services/api/** — FastAPI, Python 3.12+, boto3, Pydantic v2, huggingface_hub, httpx; serving: vLLM 0.34.0 (CPU container), Run:ai Model Streamer 0.17.3, PyTorch
  - REST API for every operation the frontend consumes, exported to `docs/api/openapi.json`
  - Backblaze B2 (S3-compatible API) access isolated in the `repo/` layer
  - Structured JSON logging with request tracing, plus `/health` and Prometheus `/metrics`
- **packages/shared/** — TypeScript types generated from the API contract by `pnpm gen:api`, consumed by `apps/web/` as a workspace dependency (pnpm workspaces)
<!-- gen:end arch-components -->

## Moving parts

```
 browser ──> apps/web (Next.js :3000)
                 │ REST (generated client)
                 ▼
            services/api (FastAPI :8000, host)          services/api/cli.py (Makefile)
              │  holds the UPLOAD key                        │ same service layer
              ├── boto3 ──> Backblaze B2 (S3 API) <──────────┘
              │             models/<model>/<40-hex commit>/...  b2-manifest.json (last)
              ├── huggingface_hub ──> Hugging Face Hub (publish only, pinned commit)
              ├── docker CLI ──> vLLM container (services/vllm, linux/arm64 CPU)
              │                    vllm serve s3://bucket/models/<model>/<commit>/
              │                    --load-format runai_streamer
              │                    receives only the SERVING key as AWS_* env
              │                    └── Run:ai Model Streamer ──> B2 range GETs
              └── httpx ──> vLLM OpenAI API (127.0.0.1:VLLM_PORT)
```

- **Control API** (`services/api`) runs on the host. It is the only component
  holding the upload key: it publishes revisions, writes manifests, verifies
  checksums, starts and stops vLLM, and proxies prompts.
- **vLLM server** is a pinned `linux/arm64` CPU image
  (`vllm/vllm-openai-cpu:v0.34.0-arm64` by digest, vLLM 0.34.0, PyTorch
  2.14.0+cpu, `runai-model-streamer[s3]==0.17.3`). It has no weight volume and no
  Hugging Face cache (`HF_HUB_OFFLINE=1`); every byte of the model streams from
  the selected B2 prefix. One container at a time.
- **CLI** (`services/api/cli.py`, driven by the `Makefile`) calls the same
  service functions as the API. The serving session is shared through the
  container's labels, so a revision started by `make serve` shows up in the UI.
- `SERVING_RUNTIME=host` swaps the container for `vllm serve` on the host
  `PATH` (the CUDA path); see `app/repo/vllm_runtime.py`.

## Backend Layering

The API follows a strict layered architecture:

```
types/     Pydantic models and pure key rules (model_keys.py) — no I/O
  |
config/    Settings (pydantic-settings) — depends only on types
  |
repo/      Every external client: boto3 (b2_client, model_store), huggingface_hub
  |        (hf_source), the docker CLI / host process (vllm_runtime, docker_probe),
  |        httpx to vLLM (vllm_client)
service/   Business logic — publish safety sequence, serving state machine, library
  |
runtime/   FastAPI routes — translate service errors to HTTP, never call repo directly
```

PyTorch and vLLM never enter the API venv: they live only in the vLLM image (or
the CUDA host install), so `pnpm test:api` stays fast and torch-free.

### Layering Rules

1. Dependencies flow downward only: `types` -> `config` -> `repo` -> `service` -> `runtime`
2. No backward imports (e.g., service must not import from runtime)
3. `boto3` only allowed in `repo/` layer; `huggingface_hub`, `httpx` and subprocess calls also live there
4. All boundary data uses Pydantic models (no raw dicts across layers)
5. Authored Python files under `services/api/app/` stay under 300 lines

### Directory Structure

<!-- gen:begin arch-directory -->
```
services/api/
  main.py                  App entrypoint, middleware, router registration
  app/
    types/                 Pydantic models, and the response-model base
    config/                Settings loaded from environment
    repo/                  B2 S3 client (data access layer)
    service/               Business logic
    runtime/               FastAPI route handlers
  scripts/                 Operational scripts (OpenAPI export, bucket CORS)
  tests/                   pytest tests (structural + integration)
```
<!-- gen:end arch-directory -->

## Boundary Invariants

- **No external SDK leakage**: `boto3`, `huggingface_hub` and the docker CLI are only used in `app/repo/`.
- **Keys cannot escape their prefix**: every model key is built by `app/types/model_keys.py` from a validated slug (`^[a-z0-9][a-z0-9.-]{1,62}$`), a 40-hex revision and a safe relative path. Deletes list exactly one revision prefix and delete only those keys.
- **Manifest last**: a prefix is servable only when `b2-manifest.json` exists, and publish writes it after every upload and size check (see [Model Publishing](docs/features/model-publishing.md)).
- **Loaded revision is checked, not assumed**: serving reports `ready` only when vLLM's `/v1/models` root equals the selected `s3://` URI, which is derived from the manifest's own prefix.
- **No cross-layer mutable state**: configuration is read-only after init. Intra-layer state (listing cache, connectivity cache, download counter, publish jobs, the serving manager, rate-limit and metrics state) is module-local and lock-guarded. Background threads: the listing-cache refresh, one worker per publish job, and the vLLM readiness wait.
- **Validated inputs**: all HTTP inputs validated by FastAPI/Pydantic; prompt `max_tokens` and `temperature` are literal option sets.

## Deployment

- **Local** — `pnpm dev` runs web (`localhost:3000`) and the control API
  (`localhost:8000`); the API starts the vLLM container on `127.0.0.1:VLLM_PORT`
  (8001). Docker must run natively (`linux/arm64` on Apple silicon or Graviton).
- **CUDA host** — `SERVING_RUNTIME=host` on a Linux GPU machine with
  `pip install vllm==0.34.0 -r services/vllm/requirements.txt`; vLLM selects
  the GPU itself. Documented in the README; not validated by this sample's runs.
- **No serverless target.** Serving needs Docker or a GPU host, so the kit's
  Vercel and Railway configs were removed (`deployment_targets` is empty). The
  `infra/` runbooks are kept as the kit ships them for reference only.

External provisioning and deployment remain explicit user-approved actions.

## Data Stores

<!-- gen:begin arch-data-stores -->
- **Backblaze B2 (S3-compatible API)** — the only data store; there is no application database
  - Every object this app writes lives under the `models/` key prefix of one bucket
  - Listing, per-key metadata and presigned URLs all come from the S3 surface below
  - The primary entity is `RevisionDetail`; one model revision is one object
<!-- gen:end arch-data-stores -->

## External Services

<!-- gen:begin arch-external-services -->
- **Backblaze B2 (S3-compatible API)** — reached only through `services/api/app/repo/`, using:
  - `upload_file / put_object` — store model files and the revision manifest
  - `head_object` — check uploaded file sizes, and the /health probe
  - `get_object` — read manifests and re-read files to verify sha256
  - `list_objects_v2` — discover models and revisions, and back the Library and bucket explorer
  - `presigned GET` — download a single file from the Library or explorer
  - `delete_object / delete_objects` — delete one revision prefix, and explorer deletes
  - `GetObject range reads (Run:ai Model Streamer)` — vLLM streams the weights and reads config and tokenizer straight from the selected prefix
<!-- gen:end arch-external-services -->

## Trust Boundaries

See [docs/SECURITY.md](docs/SECURITY.md) for full security documentation.

- **Frontend -> API** — CORS-restricted to configured origins; `CORSMiddleware` is outermost so error responses keep their headers. No authentication: this is a local tool.
- **API -> B2** — the upload key, signature v4, custom user agent `b2ai-vllm-model-serving`.
- **API -> vLLM container** — only the serving key crosses, as `AWS_*` environment values passed to `docker run -e NAME` (names in argv, values in the child environment). Loader logs are redacted before they are stored or served.
- **vLLM -> B2** — the serving key; read-only when `B2_READ_APPLICATION_KEY_ID`/`KEY` are set.
- **API -> Hugging Face Hub** — public metadata and files at a pinned commit; `HF_TOKEN` only when set.
- **Client -> B2** — presigned GET URLs for single-file downloads (10-min expiry).

## Data Flows

- **Publish**: `POST /revisions` -> inspect (commit, license, files) -> background job: download to `.local/staging/` -> sha256 -> multipart upload -> `head_object` size check -> `put` `b2-manifest.json` -> remove staging
- **Serve / switch**: `POST /serving` -> read manifest -> stop the running container -> `docker run` with the loader env -> poll `/health`, then `/v1/models` -> compare `root` with the selected URI -> `ready`
- **Prompt**: `POST /serving/completions` -> vLLM `/v1/chat/completions` -> answer plus the answering revision
- **Verify**: `POST /revisions/{model}/{revision}/verify` -> stream each file from B2 (read client) -> compare sha256 and size with the manifest
- **Library / revisions**: `list_objects_v2` per model prefix + manifests; no database

## User-agent surfaces

| Client | Where | Carries `b2ai-vllm-model-serving` |
|---|---|---|
| boto3 upload and read clients | `app/repo/b2_client.py` (`user_agent_extra`) | yes |
| boto3 inside vLLM (lists the prefix, pulls config and tokenizer) | `AWS_SDK_UA_APP_ID` in the loader env | yes, observed as `app/b2ai-vllm-model-serving` |
| Run:ai native S3 client (streams the safetensors ranges) | `libstreamers3.so` (AWS CRT) | **no**, observed as `CRTS3NativeClient/1.3.1 platform/unknown` |

The native streamer client exposes no user-agent setting through its documented
environment variables, so weight streaming is not attributed. This is a recorded
gap, not a claim of full loader attribution (see the README "User-agent
coverage").

## Observability

- Structured JSON logging on all API requests with `request_id`
- `/metrics` (Prometheus: request count and latency per route)
- `/health` (B2 connectivity, serving state, Docker availability)
- Per-session loader logs under `.local/serving/<session-id>/vllm.log`, served by `GET /serving/logs`
- Trial and self-test evidence under `.local/trial/` and `.local/selftest/`

## API Contract

<!-- gen:begin arch-api-contract -->
- Checked-in OpenAPI artifact: `docs/api/openapi.json`
- Export / check: `pnpm contract:export` / `pnpm contract:check`
- Generate the client seam from it: `pnpm gen:api` (drift gate: `pnpm gen:check`)
- FastAPI freshness test: `services/api/tests/test_openapi_contract.py`
- Frontend route drift test: `apps/web/src/lib/api-contract.test.ts`

The FastAPI routers and Pydantic models are the single source of truth. The
frontend's `API_CLIENT_ROUTES` registry, the `qk` query-key factory and the
shared TypeScript types are **generated** from the exported artifact by
`pnpm gen:api`, so the client cannot drift from the backend — there is no
hand-written copy left to disagree. The two contract tests are kept as a
belt-and-braces check that the generated files and the committed artifact are
still in step.

| Route | Returns | Generated client route |
| --- | --- | --- |
| `DELETE /files-by-key` | `DeleteFileResponse` | `fileByKeyDelete` |
| `DELETE /files/{key}` | `DeleteFileResponse` | `legacyFileDelete` |
| `DELETE /revisions/{model}/{revision}` | `DeleteRevisionResult` | `revisionDelete` |
| `DELETE /serving` | `ServingStatus` | `servingStop` |
| `GET /files` | `FileMetadata[]` | `files` |
| `GET /files-by-key/detail` | `FileMetadataDetail` | `fileByKeyDetail` |
| `GET /files-by-key/download` | `FileUrlResponse` | `fileByKeyDownload` |
| `GET /files-by-key/metadata` | `FileMetadata` | `fileByKeyMetadata` |
| `GET /files-by-key/preview` | `FileUrlResponse` | `fileByKeyPreview` |
| `GET /files-by-key/text` | `TextPreview` | `fileByKeyText` |
| `GET /files/{key}` | `FileMetadata` | `legacyFileMetadata` |
| `GET /files/{key}/download` | `FileUrlResponse` | `legacyFileDownload` |
| `GET /files/{key}/preview` | `FileUrlResponse` | `legacyFilePreview` |
| `GET /files/stats` | `UploadStats` | `fileStats` |
| `GET /files/stats/activity` | `DailyUploadCount[]` | `uploadActivity` |
| `GET /health` | `HealthStatus` | `health` |
| `GET /library` | `LibraryEntry[]` | `library` |
| `GET /metrics` | — | _server-only_ |
| `GET /models` | `ModelSummary[]` | `models` |
| `GET /publish-jobs` | `PublishJob[]` | `publishJobs` |
| `GET /publish-jobs/{job_id}` | `PublishJob` | `publishJob` |
| `GET /revisions` | `RevisionSummary[]` | `revisions` |
| `GET /revisions/{model}/{revision}` | `RevisionDetail` | `revisionDetail` |
| `GET /serving` | `ServingStatus` | `serving` |
| `GET /serving/logs` | `ServingLogs` | `servingLogs` |
| `GET /settings/server` | `ServerConfig` | `serverSettings` |
| `POST /revisions` | — | `revisionPublish` |
| `POST /revisions/{model}/{revision}/verify` | `VerifyResult` | `revisionVerify` |
| `POST /serving` | — | `servingStart` |
| `POST /serving/completions` | `PromptResult` | `servingCompletion` |
| `POST /sources/inspect` | `SourceInspection` | `sourceInspect` |
<!-- gen:end arch-api-contract -->

## Canonical Files

<!-- gen:begin arch-canonical-files -->
Hand-written — this is the file to edit:

- Layered API handler: `services/api/app/runtime/`
- Service orchestration: `services/api/app/service/`
- B2 data access (repo layer): `services/api/app/repo/b2_client.py`
- Pydantic models: `services/api/app/types/` (`base.py` carries the response-model config)
- Config (pydantic-settings): `services/api/app/config/settings.py`
- Structural tests: `services/api/tests/test_structure.py`
- OpenAPI exporter: `services/api/scripts/export_openapi.py`
- Frontend API client — error policy, transport, fallback: `apps/web/src/lib/api-client.ts`
- Frontend data layer — caching, invalidation, polling: `apps/web/src/lib/queries.ts`
- Shared type barrel: `packages/shared/src/types.ts`
- Generator policy: `scripts/gen/api-gen.config.json`
- Sample manifest behind the generated docs: `docs/exec-plans/sample.json`

Generated — **never hand-edit**; change the source and re-run the command:

- `docs/api/openapi.json` — `pnpm contract:export` (source: the routers and models)
- `packages/shared/src/generated/api-types.ts` — `pnpm gen:api`
- `apps/web/src/lib/generated/api-routes.ts` — `pnpm gen:api`
- `apps/web/src/lib/generated/query-keys.ts` — `pnpm gen:api`
- The marker-delimited regions of this file, `AGENTS.md`, `README.md` and the 0 `infra/` runbooks — `pnpm gen:docs`
<!-- gen:end arch-canonical-files -->

## Core Features

<!-- gen:begin arch-core-features -->
- [Model Publishing](docs/features/model-publishing.md) — inspect, publish, verify and delete pinned model revisions
- [Model Serving](docs/features/model-serving.md) — start vLLM from a B2 prefix and switch revisions by restart
- [Prompt Playground](docs/features/prompt-playground.md) — prompt the OpenAI-compatible API and see which revision answered
- [Library](docs/features/library.md) — models, revisions, files and manifests under the models root
- [Bucket Explorer](docs/features/file-browser.md) — browse, preview, download and delete any object in the bucket
- [Dashboard](docs/features/dashboard.md) — models, revisions, stored bytes and serving state
- [Settings](docs/features/settings.md) — theme, prompt defaults and read-only server config
<!-- gen:end arch-core-features -->

## References

<!-- gen:begin arch-references -->
- [docs/SECURITY.md](docs/SECURITY.md) — security principles and implementation
- [docs/RELIABILITY.md](docs/RELIABILITY.md) — reliability expectations
- [AGENTS.md](AGENTS.md) — architectural invariants and agent instructions
<!-- gen:end arch-references -->
