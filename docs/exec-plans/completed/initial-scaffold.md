# Initial scaffold plan: vllm-object-storage-model-serving

Starter kit: `backblaze-b2-samples/vibe-coding-starter-kit` at commit
`1de5cbe7fe9cb3dd5f47180a63a357db6c2d02be`. Everything below is the delta against
that tree. The kit is the ceiling: keep what this app uses, trim the rest.

## 1. Purpose

**Problem:** Teams that serve open models keep weights on local disks or behind a model hub, so knowing exactly which model revision a server loaded, and switching it, means copying files by hand onto every host.
**For:** ML platform and inference engineers who run vLLM and want versioned model storage they control, without an extra mirror service.
**What it does:**
- Publishes an open model at an exact source commit to its own prefix with a SHA-256 manifest
- Starts real vLLM straight from that prefix with Run:ai Model Streamer over the S3 API
- Answers prompts through the vLLM OpenAI-compatible API and records the loaded revision
- Switches the served revision by changing the configured prefix and restarting the server
- Verifies uploaded files against the manifest and captures loader evidence for each run
**Where B2 fits:** B2 holds every pinned model revision under its own prefix, so vLLM streams weights directly from the bucket and a revision switch is a prefix change, not a file copy.

Out of scope: benchmarks, loading-path comparisons, local NVMe or staged-copy
comparisons, cold-start claims, performance dashboards, model-quality claims,
multi-node serving, autoscaling, training, fine-tuning, a custom loader, a
Hub-compatible mirror service, and authentication on the app API (local tool).

## 2. Architecture delta from the starter kit

Three moving parts:

- **Control API** (`services/api`, FastAPI, runs on the host): the only component
  that holds the upload key. Publishes revisions, writes manifests, verifies
  checksums, starts and stops the vLLM server, proxies prompts, and backs the
  Library and bucket explorer.
- **vLLM server** (`services/vllm/`, a pinned `linux/arm64` CPU container image
  with vLLM 0.34.0 and `runai-model-streamer[s3]==0.17.3`): started by the API
  (or the CLI) with `vllm serve s3://<bucket>/<prefix> --load-format runai_streamer`.
  It receives only the read-only serving key, mapped to the loader's `AWS_*`
  settings. No volume with weights, no Hugging Face cache, `HF_HUB_OFFLINE=1`.
- **CLI** (`services/api/cli.py`, same service layer as the API, called by the
  `Makefile`): `select`, `publish`, `serve`, `prompt`, `switch`, `verify`,
  `stop`, `trial`. `make test` and `make demo` drive it.

Serving runtime is pluggable in `app/repo/vllm_runtime.py`:
`SERVING_RUNTIME=docker` (default: the CPU container, the validated path) or
`SERVING_RUNTIME=host` (runs `vllm serve` from the host `PATH`, the documented
CUDA path: `pip install vllm==0.34.0 runai-model-streamer[s3]==0.17.3` on a Linux
CUDA host; vLLM picks the GPU itself). Device rule: CPU by default, CUDA when the
host runtime has a GPU; Apple MPS is not a vLLM backend, so the Mac path is CPU
in Docker. This is recorded in the README.

The API layering stays the kit's (`types -> config -> repo -> service -> runtime`,
enforced by `tests/test_structure.py`). boto3, `huggingface_hub`, the Docker CLI
subprocess and the httpx client to vLLM all live in `app/repo/`. PyTorch and vLLM
live only inside the vLLM image (and the CUDA host install), never in the API venv,
so the API tests stay fast and torch-free.

| Keep (as is or lightly adapted) | Trim (remove) | Add |
|---|---|---|
| Monorepo layout, pnpm workspaces, `scripts/*` (doctor, setup, dev, gen-api, gen-docs, check-agent-docs, wait-ready, pick-port, python-runtime) | `apps/web/src/app/upload/`, `components/upload/*` | `services/vllm/Dockerfile` (pinned base, `linux/arm64`), `services/vllm/requirements.txt` (pins), `services/vllm/README.md` |
| `app/repo/b2_client.py` (client factory, listing cache, head, delete, presigned GET) | `lib/upload-queue-context.tsx`, `lib/upload-file-types.ts`, `lib/upload-status.ts` and their tests | `app/repo/model_store.py`: managed multipart upload (`upload_file`), manifest put/get, streamed sha256 re-read, prefix listing, prefix-scoped delete |
| **Bucket explorer** `/files` (`components/files/*`, `lib/file-tree.ts`): full-bucket browse, non-removable | Browser presigned upload: `app/runtime/upload.py`, `app/service/upload.py`, `app/repo/b2_upload.py`, `app/types/upload.py`, `tests/test_upload_*.py` | `app/repo/hf_source.py`: `huggingface_hub` `model_info` / `list_repo_files` / `snapshot_download` at a pinned commit into a temp dir |
| Health route (extended), metrics, rate limit, error types, structured logging | Metadata extraction (`service/metadata.py`, pypdf, `docs/features/metadata-extraction.md`, its tests); the file detail panel keeps head-object fields | `app/repo/vllm_runtime.py` (docker and host runtimes: start, stop, status, logs), `app/repo/vllm_client.py` (httpx: `/health`, `/v1/models`, `/v1/chat/completions`) |
| Dashboard `/` (rewritten) and `components/dashboard/*` structure | `infra/vercel/`, `infra/railway/`, root and service `vercel.json`, `railway.json`, `services/api/railway.json`, `services/api/index.py`, `tests/test_vercel_entrypoint.py` (serving needs Docker or a GPU host; no serverless target) | `app/service/publish.py`, `verify.py`, `serving.py` (env mapping, start/switch/stop, readiness wait, loaded-revision check), `prompt.py`, `library.py`, `revisions.py`, `publish_jobs.py` (in-process background jobs) |
| Settings page and `settings-form.tsx` (theme kept; demo fields replaced, see section 4) | `apps/web/e2e/upload.spec.ts` (replaced) | `app/runtime/models.py`, `revisions.py`, `publish_jobs.py`, `serving.py`, `library.py`, `server_settings.py` routers; matching `app/types/*.py` |
| `/design`, `components/ui/*`, layout, command palette, theme, `api-client.ts`, generated query keys | | Web pages: `/revisions`, `/revisions/[model]/[revision]`, `/serving` (status, logs, prompt playground), `/library` |
| `docs/` skeleton, generators, `docs/api/openapi.json` (regenerated), `setup_b2_cors.py` | | **Library** asset explorer `/library`: scoped to `MODELS_ROOT`, grouped model -> revision -> files, with manifest status per revision |
| CI workflow (adapted: API offline tests, web verify, Docker build of the vLLM image is NOT in CI) | | `Makefile`, `services/api/cli.py`, `fixtures/models.yaml`, `scripts/trial.sh`, `services/api/scripts/ua_probe.py`, `services/api/live_tests/test_selftest_vllm_serving.py` |

Tension note: the bucket explorer stays even though the Library covers the app's
own objects. It is the kit's non-removable full-bucket browse and the place to
inspect objects the app did not write.

### Key layout in B2

```
<MODELS_ROOT><model>/<revision>/config.json
<MODELS_ROOT><model>/<revision>/generation_config.json
<MODELS_ROOT><model>/<revision>/model.safetensors          (or sharded *.safetensors + index)
<MODELS_ROOT><model>/<revision>/tokenizer.json, tokenizer_config.json, special_tokens_map.json, vocab.json, merges.txt
<MODELS_ROOT><model>/<revision>/LICENSE / README.md        (license and attribution files the source ships)
<MODELS_ROOT><model>/<revision>/b2-manifest.json           (written LAST)
```

`MODELS_ROOT` defaults to `models/`. `<model>` is a slug of the repo id
(`smollm2-135m-instruct`, `^[a-z0-9][a-z0-9.-]{1,62}$`); `<revision>` is the full
40-hex source commit. Validation rejects anything else so no key escapes its
prefix. The source layout is preserved file for file. Only `*.safetensors`
weights are published (`*.bin`, `*.pt`, `*.pth`, `*.ckpt` and `*.gguf` are
excluded, so no pickle format reaches the bucket). If the trial shows the streamer
or vLLM trips on the extra `b2-manifest.json` in the prefix, move manifests to
`<MODELS_ROOT>_manifests/<model>/<revision>.json` and record the deviation.

Manifest:

```json
{
  "schema_version": 1,
  "model": "smollm2-135m-instruct",
  "source": { "type": "huggingface", "repo_id": "HuggingFaceTB/SmolLM2-135M-Instruct", "revision": "<40-hex commit>" },
  "license": { "id": "apache-2.0", "files": ["LICENSE"] },
  "prefix": "models/smollm2-135m-instruct/<commit>/",
  "files": [ { "path": "model.safetensors", "size_bytes": 0, "sha256": "<hex>" } ],
  "total_bytes": 0,
  "published_at": "2026-11-28T00:00:00Z",
  "publisher": { "app": "vllm-object-storage-model-serving", "user_agent": "b2ai-vllm-model-serving" }
}
```

Publish order (the safety rule): resolve the commit, check license and required
files (`config.json`, at least one `*.safetensors`, a tokenizer), download into a
temp dir, hash every file, upload every file, `head_object` size check per file,
then write `b2-manifest.json` LAST, then delete the temp dir. A prefix without a
manifest is shown as "incomplete" and `serve` refuses it. Publishing a revision
whose manifest already exists returns 409 unless `--force`.

### Serving flow (the env mapping)

`app/service/serving.py` builds the loader environment from the standard
variables and nothing else:

| Loader setting | From |
|---|---|
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | `B2_READ_APPLICATION_KEY_ID` / `B2_READ_APPLICATION_KEY` when set, else `B2_APPLICATION_KEY_ID` / `B2_APPLICATION_KEY` (doctor warns that serving then runs with the upload key) |
| `AWS_ENDPOINT_URL` | `https://s3.<B2_REGION>.backblazeb2.com` |
| `AWS_REGION`, `AWS_DEFAULT_REGION` | `B2_REGION` |
| `AWS_EC2_METADATA_DISABLED` | `true` |
| `RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING` | `0` |
| `AWS_SDK_UA_APP_ID` | `b2ai-vllm-model-serving` |
| `HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE` | `1` |

Secrets are passed to `docker run` as `-e NAME` with the value only in the child
process environment, never on the command line, and never logged. The command:

```
docker run --rm --platform linux/arm64 --name <VLLM_CONTAINER_NAME> -p <VLLM_PORT>:8000 \
  -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_ENDPOINT_URL ... \
  <VLLM_IMAGE> vllm serve s3://<bucket>/<MODELS_ROOT><model>/<revision>/ \
  --load-format runai_streamer --served-model-name <model> \
  --max-model-len 2048 --dtype <VLLM_DTYPE>
```

Readiness: poll vLLM `/health`, then `/v1/models`; the `root` of the served model
must equal the selected `s3://` URI, and the API compares that URI against the
manifest's prefix and source revision. A switch stops the running container,
starts a new one with the new prefix and re-checks. Loader logs are kept
(`docker logs`, credentials redacted) per serving session under
`.local/serving/<session-id>/vllm.log` and served by `GET /serving/logs`.

### Compatibility trial (first build step, before writing app code)

`scripts/trial.sh` (`make trial`), run on the local Mac:

1. Record host (`uname -m`, macOS version, CPU), Docker version and server
   platform.
2. Build `services/vllm/Dockerfile` for `linux/arm64`. Prefer an official vLLM
   0.34.0 CPU arm64 image pinned by digest if one is published; otherwise build
   from vLLM's own CPU Dockerfile at tag `v0.34.0`. Install
   `runai-model-streamer[s3]==0.17.3` on top. Record `vllm --version`, the streamer
   version and `torch.__version__` from inside the image.
3. Publish the first pinned revision with the CLI and serve it from B2 with fresh
   caches. Request one completion. Inspect the loader log lines that name the
   streamer and the `s3://` URI, and confirm no `*.safetensors` file exists
   inside the container's filesystem.
4. User-agent observation: run the streamer once more against
   `services/api/scripts/ua_probe.py` (a local HTTP capture endpoint started as a
   sidecar container that logs method, path and `User-Agent`, then answers 403)
   with `AWS_ENDPOINT_URL` pointing at it. This shows the headers the Python and
   native clients emit, including whether `AWS_SDK_UA_APP_ID` appears. Requests are
   expected to fail there; only the headers matter. Record the observed values.
5. Negative checks: a missing prefix and a denied key each make startup fail
   (non-zero exit, no ready state).
6. Write `.local/trial/<timestamp>/trial.json` (platform, versions, image digest,
   results, observed user agents) and summarize it in the README.

If the local `linux/arm64` trial fails, record the failure and its logs in the
README, keep the code, and run the same trial on the documented fallback: a
small Linux x86_64 CPU host with AVX512, set up by the person running the sample.
x86 emulation on the Mac is not an option (Rosetta does not translate AVX512), and
the sample never substitutes a mock or a different inference engine.

## 3. B2 surface

All app-created clients go through `app/repo/b2_client.py`:
`Config(user_agent_extra="b2ai-vllm-model-serving", signature_version="s3v4", ...)`,
endpoint derived from `B2_REGION`. A second factory builds the read-only client
for verify and Library reads from the serving key when it is set. No b2-native API
anywhere. Clients created by the streamer inside vLLM are attributed through
`AWS_SDK_UA_APP_ID=b2ai-vllm-model-serving`; whatever the trial observes is
recorded, and if the native client does not carry it the README states the gap
and does not claim complete loader attribution.

| Operation | Why |
|---|---|
| `upload_file` (managed multipart) / `put_object` | model files and the manifest |
| `head_object` / `head_bucket` | per-file size check after publish; `/health` probe |
| `get_object` | read manifests; streamed re-read to verify sha256 |
| `list_objects_v2` | models and revisions discovery (`Delimiter="/"`), Library, bucket explorer |
| presigned GET | download a single file from the Library or explorer |
| `delete_object` / `delete_objects` | delete one revision prefix (refused while it is served); explorer delete; self-test cleanup of its own keys |
| streamer `GetObject` (range reads, inside vLLM) | vLLM streams weights and reads config and tokenizer from the selected prefix |

### API endpoints (the single list)

Kept from the kit: `GET /metrics`, `GET /files`, `GET /files/stats`,
`GET /files/stats/activity`, `GET /files-by-key/{download,preview,metadata,detail}`,
`DELETE /files-by-key`, and the `/files/{key:path}` equivalents.

Changed: `GET /health` keeps `HealthStatus` and adds `serving_state: str`,
`docker_available: bool`.

Removed: `POST /upload/presign`, `POST /upload/verify`.

Added:

| Path | Method | Request model | Response model |
|---|---|---|---|
| `/models` | GET | none | `list[ModelSummary {model, repo_id, revision_count, total_bytes}]` |
| `/sources/inspect` | POST | `SourceInspectRequest {repo_id, revision}` | `SourceInspection {repo_id, revision (resolved 40-hex), license, files: list[{path, size_bytes, included: bool}], has_weights, has_tokenizer, has_config, publishable, reasons: list[str]}` |
| `/revisions` | GET | query `model?` | `list[RevisionSummary {model, revision, repo_id, prefix, s3_uri, file_count, total_bytes, license, published_at, complete: bool, is_serving: bool}]` |
| `/revisions` | POST | `PublishRequest {repo_id, revision, model?, force: bool = false}` | `PublishJob` (202; 409 manifest exists; 422 not publishable) |
| `/publish-jobs/{job_id}` | GET | none | `PublishJob {job_id, model, revision, state: queued\|downloading\|uploading\|verifying\|succeeded\|failed, files_done, files_total, bytes_done, bytes_total, error?, started_at, finished_at?}` |
| `/revisions/{model}/{revision}` | GET | none | `RevisionDetail {...RevisionSummary, manifest: Manifest?, files: list[{path, size_bytes, sha256?}]}` |
| `/revisions/{model}/{revision}/verify` | POST | none | `VerifyResult {match, files: list[{path, expected_sha256, actual_sha256, size_expected, size_actual, match}]}` |
| `/revisions/{model}/{revision}` | DELETE | query `confirm` must equal the first 7 characters of `revision` | `DeleteRevisionResult {deleted_keys}` (409 while served) |
| `/serving` | GET | none | `ServingStatus {state: stopped\|starting\|ready\|failed, runtime, model?, revision?, source_revision?, s3_uri?, loaded_root?, served_model_name?, session_id?, started_at?, ready_at?, error?, vllm_version?, streamer_version?, image?}` |
| `/serving` | POST | `ServeRequest {model, revision}` | `ServingStatus` (202; starts, or switches by stop and restart; 409 incomplete revision) |
| `/serving` | DELETE | none | `ServingStatus` |
| `/serving/logs` | GET | query `tail: int = 200` | `ServingLogs {session_id?, lines: list[str]}` |
| `/serving/completions` | POST | `PromptRequest {prompt, max_tokens: 16\|32\|64\|128 = 64, temperature: 0.0\|0.7 = 0.0}` | `PromptResult {served_model_name, loaded_root, model, revision, source_revision, text, finish_reason, prompt_tokens, completion_tokens, latency_ms}` (409 when not ready) |
| `/library` | GET | query `model?`, `revision?` | `list[LibraryEntry {key, model, revision, path, kind: weights\|config\|tokenizer\|manifest\|license\|other, size_bytes, last_modified}]` |
| `/settings/server` | GET | none | `ServerConfig {models_root, serving_runtime, vllm_image, vllm_port, vllm_version, streamer_version, read_key_configured, attribution_token}` |

Error bodies use the kit's error type with a stable `code`.

## 4. Key features

- **Model publishing**: inspect a Hugging Face repo at a pinned commit (license,
  files), publish the complete model to its revision prefix with a SHA-256
  manifest written last. Doc: `docs/features/model-publishing.md`.
- **Direct serving from B2**: start real vLLM with `--load-format runai_streamer`
  from the selected `s3://` prefix, readiness and loaded-revision check, loader
  logs. Doc: `docs/features/model-serving.md`.
- **Prompt playground**: send a prompt through the OpenAI-compatible API and see
  the revision that answered. Doc: `docs/features/prompt-playground.md`.
- **Revision switch**: serve another published revision by changing the prefix
  and restarting, with the new revision confirmed. Covered in `model-serving.md`.
- **Library**: asset explorer scoped to `MODELS_ROOT`: models, revisions, files,
  manifest status, checksum verify. Doc: `docs/features/library.md`.
- **Bucket explorer** (kept), **Dashboard** (rewritten: models, revisions, total
  stored bytes, serving state and revision, last prompt), **Settings**. Docs:
  `docs/features/file-browser.md`, `dashboard.md`, `settings.md`.

### Model and device (no external API)

| Feature | Provider / model | deployment | Est. cost per demo run | Key env var |
|---|---|---|---|---|
| Serving | vLLM 0.34.0 CPU (container) with Run:ai Model Streamer 0.17.3, model `HuggingFaceTB/SmolLM2-135M-Instruct` (about 270 MB in safetensors) | local | $0 (B2 storage of two revisions, about 0.6 GB, plus download egress inside the free allowance) | none |
| Model source | Hugging Face Hub, public repo, pinned commits | local (downloaded once by publish) | $0 | `HF_TOKEN` optional, only for gated or private sources |

Device rule: CPU by default; CUDA when `SERVING_RUNTIME=host` runs on a CUDA host
(vLLM selects the GPU). MPS is not a vLLM backend; the Mac path is CPU in Docker
`linux/arm64`. `VLLM_DTYPE` default `auto`; the trial records the dtype that works
on arm64 CPU (expected `bfloat16` or `float32`). Never run two heavy ML processes
at once: one vLLM container at a time.

No Genblaze: no remote AI provider is used.

### Model selection and licenses

`fixtures/models.yaml` pins the model and two source revisions. They are
confirmed before the fixtures are published:

1. `huggingface_hub.list_repo_commits("HuggingFaceTB/SmolLM2-135M-Instruct")`;
   pick two distinct commits where `list_repo_files(revision=...)` includes
   `config.json`, `*.safetensors` and a tokenizer, and whose weights differ
   (different safetensors sha256 or LFS oid) if such a pair exists; if not, two
   commits with complete files and the same weights are acceptable, and the README
   says the switch is a revision switch with identical weights.
2. Read the model card license metadata at each commit: must be `apache-2.0`.
   Keep `LICENSE` or the card license text in the published prefix.
3. Record repo, commit, date, license and per-file sha256 in the YAML and in a
   README "Model revisions and licenses" table.
4. If the repo does not offer two usable revisions, use the base
   `HuggingFaceTB/SmolLM2-135M` (Apache-2.0) as the second fixture and record the
   deviation. Exclude non-commercial, research-only, revenue-threshold and
   unlicensed alternatives. Weights are never committed.

### Primary entity: Model revision (lifecycle in the UI)

| Verb | UI |
|---|---|
| create | `/revisions` "Publish revision" dialog: inspect a repo at a commit, see license and files, then publish with live progress; "Publish demo revisions" button for the two fixtures |
| read | `/revisions` table (model filter) and `/revisions/[model]/[revision]` detail: files, sizes, sha256, manifest JSON, license, `s3://` URI, serving badge |
| delete | detail page danger zone: `AlertDialog`, type the 7-character short revision; deletes only that prefix; disabled while served |
| run | detail page "Serve this revision" (start or switch), `/serving` prompt playground, and "Verify checksums" |

Omitted verb: **edit**, not user-accessible because a published revision is
immutable by design: its files and manifest are pinned to a source commit, and
editing them would break the checksum guarantee the sample demonstrates. Changing
a model means publishing a new revision.

### Form UX conventions

Publish revision (create) form:

| Field | Control | Default hint (placeholder / FormDescription) |
|---|---|---|
| `repo_id` | text input | placeholder `HuggingFaceTB/SmolLM2-135M-Instruct`; "public Hugging Face model repo" |
| `revision` | text input | placeholder `a 40-character commit`; "a commit keeps the published files reproducible" |
| `model` | text input, optional | placeholder `smollm2-135m-instruct`; "derived from the repo id when empty" |
| `force` | `Switch` | off; "replace an existing manifest" |

Other forms:

| Form | Field | Control | Default |
|---|---|---|---|
| Serve | `model` | `Select` of models | the served or first model |
| Serve | `revision` | `Select` of that model's complete revisions | the newest |
| Prompt | `prompt` | `Textarea` | placeholder `Explain object storage in one sentence.` |
| Prompt | `max_tokens` | `Select` 16 / 32 / 64 / 128 | 64 |
| Prompt | `temperature` | `RadioGroup` 0.0 / 0.7 | 0.0 |
| Delete revision | confirmation | text input must equal the short revision | empty |

Settings: theme (kept), a read-only "Server" card from `GET /settings/server`,
and two demo preferences stored locally (default `max_tokens` `Select`, default
`temperature` `RadioGroup`) that prefill the prompt form. `settings-form.tsx` is
the exemplar for both rules.

### Configuration (new env vars)

| Name | Read by | Default | Note |
|---|---|---|---|
| `B2_READ_APPLICATION_KEY_ID` | API, CLI | unset | read-only serving key ID, passed to vLLM; falls back to the upload key |
| `B2_READ_APPLICATION_KEY` | API, CLI | unset | secret; read-only serving key |
| `MODELS_ROOT` | API, CLI | `models/` | root of `<model>/<revision>/` prefixes |
| `SERVING_RUNTIME` | API, CLI | `docker` | `docker` (CPU container) or `host` (`vllm serve` on PATH, CUDA path) |
| `VLLM_IMAGE` | API, CLI | `vllm-object-storage-model-serving/vllm-cpu:0.34.0` | built by `make vllm-image` |
| `VLLM_PORT` | API, CLI | `8001` | host port for the vLLM API |
| `VLLM_CONTAINER_NAME` | API, CLI | `vllm-object-storage-model-serving` | one container at a time |
| `VLLM_DTYPE` | API, CLI | `auto` | passed to `--dtype` |
| `VLLM_MAX_MODEL_LEN` | API, CLI | `2048` | |
| `VLLM_STARTUP_TIMEOUT_SECONDS` | API, CLI | `600` | readiness wait |
| `VLLM_CPU_KVCACHE_SPACE` | vLLM | `1` | GiB of CPU KV cache |
| `HF_TOKEN` | API, CLI | unset | secret; only for gated or private sources at publish time |

### Commands

`Makefile` (thin wrappers around `services/api/.venv/bin/python cli.py`):
`make setup`, `make vllm-image`, `make trial`, `make publish REPO=... REVISION=...`,
`make serve MODEL=... REVISION=...`, `make prompt PROMPT=...`, `make switch`,
`make verify-revision`, `make stop`, `make test` (the live end-to-end check),
`make demo` (publish one revision, serve it, print a prompt and response, stop),
`make verify` (alias of `pnpm verify`, offline). pnpm mirrors: `pnpm selftest`,
`pnpm demo`, `pnpm trial`.

### Tests

API offline tests (`services/api/tests/`, stubbed storage, no network, no Docker):

- `test_publish_order.py`: manifest written after every file and size check;
  failure mid-upload leaves no manifest; existing manifest -> 409; non-safetensors
  weight files excluded; missing config, tokenizer or weights -> 422; temp dir
  removed.
- `test_manifest.py`: shape, sha256 per file, revision must be 40-hex, model slug
  and key validation (no prefix escape).
- `test_serving_env.py`: `B2_*` -> `AWS_*` mapping, read key preferred, upload-key
  fallback warning, `AWS_SDK_UA_APP_ID`, offline HF flags, secrets never in argv
  or logs, docker command shape (`--load-format runai_streamer`, `s3://` URI).
- `test_serving_state.py`: start, ready only when `/v1/models` root equals the
  selected URI, switch stops then starts, failure state on timeout or exit,
  incomplete revision refused, delete refused while served.
- `test_verify.py`, `test_library.py`, `test_log_redaction.py`,
  `test_user_agent.py` (client config carries `b2ai-vllm-model-serving`), plus the
  kit's retained tests.

Self-test (`make test` -> `services/api/live_tests/test_selftest_vllm_serving.py`,
marker `selftest`; requires real B2 credentials, Docker and the built image). It
sets `MODELS_ROOT=selftest/<run-id>/models/` and asserts:

1. Publish: both fixture revisions publish under separate prefixes with complete
   weights, tokenizer and config; every uploaded file re-read from B2 matches its
   manifest sha256 and size; the local staging dir is gone.
2. Serve revision A with a fresh container, no weight volume and offline HF
   settings; `/v1/models` root equals A's `s3://` URI; loader logs name the
   streamer and the URI; no `*.safetensors` file exists in the container.
3. Prompt: a chat completion through the OpenAI-compatible API returns non-empty
   text.
4. Switch: change the prefix to revision B, restart, confirm root and manifest
   source revision equal B's, and get another non-empty completion.
5. Negative: a missing prefix and a denied key each fail startup.
6. Evidence: writes `.local/selftest/<run-id>/evidence.json` (platform, image
   digest, versions, commits, prefixes, manifests' sha256, loader log excerpts,
   API results, observed user agents) with no credentials; then deletes only the
   keys it wrote and asserts the run prefix is empty.

The README "Validation record" section records the run: loaded revisions, loader,
platform, versions and result, identified as CPU evidence.

Web: vitest for new libs (revision formatting, serving state badge mapping, form
schemas); Playwright `e2e/revisions.spec.ts` replaces the upload spec (list,
publish form validation, serve and prompt flow) with the API mocked.

## 5. Doc transforms

- Rewrite: `README.md` (generator regions plus hand-written sections: what it
  shows, prerequisites (Docker with enough memory, Python 3.12, a bucket and two
  scoped keys), quickstart with `make demo`, the env mapping table, key layout and
  manifest, publish safety rule, revision switch, user-agent coverage as observed,
  CUDA deployment requirements, "Model revisions and licenses", "Validation
  record", "Related samples" linking `hf-cache-sync` (cache sync that complements
  publishing) and `b2-model-training-reference-architectures`, each linked only if
  it is public, and a short note on when a Hub-compatible mirror configured with
  `HF_ENDPOINT` fits better than direct S3 loading), `ARCHITECTURE.md`,
  `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `PRODUCT.md`, `docs/app-workflows.md`,
  `docs/features/dashboard.md`, `docs/features/file-browser.md`,
  `docs/features/settings.md`, `docs/SECURITY.md` (two keys, read-only serving key,
  secrets never in argv or logs, safetensors only, prefix-scoped deletes),
  `docs/RELIABILITY.md` (manifest-last, incomplete prefixes refused, readiness and
  loaded-root check, one container at a time), `docs/verification.md` (offline
  gates, `make trial`, `make test` and what it asserts), `docs/dev-workflows.md`
  (image build, Makefile, lockfiles).
- Delete: `docs/features/file-upload.md`, `docs/features/metadata-extraction.md`.
  `infra/vercel/README.md` and `infra/railway/README.md` stay as the kit's frozen
  reference (`pnpm gen:docs` writes regions into them), marked as not used by this
  app.
- New stubs from `docs/features/_template.md`: `model-publishing.md`,
  `model-serving.md`, `prompt-playground.md`, `library.md`.
- Once the sample is public, the matching architecture in
  `b2-model-training-reference-architectures` links to it.

### Declared identity (`docs/exec-plans/sample.json`)

Written before running `pnpm gen:docs`, exactly as below:

```json
{
  "$schema": "../../scripts/gen/sample.schema.json",
  "schema_version": 1,
  "name": "vLLM Object Storage Model Serving",
  "slug": "vllm-object-storage-model-serving",
  "package_scope": "@vllm-object-storage-model-serving",
  "purpose": "Publish an open model at an exact source commit to Backblaze B2 with a SHA-256 manifest, serve it with real vLLM streaming the weights from the B2 prefix through Run:ai Model Streamer, and switch the served revision by changing the prefix and restarting.",
  "tagline": "Serve pinned model revisions with vLLM straight from Backblaze B2.",
  "primary_entity": { "schema": "RevisionDetail", "singular": "model revision", "plural": "model revisions" },
  "features": [
    { "title": "Model Publishing", "route": "/revisions", "doc": "docs/features/model-publishing.md", "summary": "inspect, publish, verify and delete pinned model revisions", "workflow_heading": "Publish a Model Revision" },
    { "title": "Model Serving", "route": "/serving", "doc": "docs/features/model-serving.md", "summary": "start vLLM from a B2 prefix and switch revisions by restart", "workflow_heading": "Serve and Switch Revisions" },
    { "title": "Prompt Playground", "route": "/serving", "doc": "docs/features/prompt-playground.md", "summary": "prompt the OpenAI-compatible API and see which revision answered", "workflow_heading": "Send a Prompt" },
    { "title": "Library", "route": "/library", "doc": "docs/features/library.md", "summary": "models, revisions, files and manifests under the models root", "workflow_heading": "Browse the Library" },
    { "title": "Bucket Explorer", "route": "/files", "doc": "docs/features/file-browser.md", "summary": "browse, preview, download and delete any object in the bucket", "workflow_heading": "Browse the Bucket" },
    { "title": "Dashboard", "route": "/", "doc": "docs/features/dashboard.md", "summary": "models, revisions, stored bytes and serving state", "workflow_heading": "View Dashboard" },
    { "title": "Settings", "route": "/settings", "doc": "docs/features/settings.md", "summary": "theme, prompt defaults and read-only server config", "workflow_heading": "Change Preferences" }
  ],
  "b2_surface": [
    { "operation": "upload_file / put_object", "why": "store model files and the revision manifest" },
    { "operation": "head_object", "why": "check uploaded file sizes, and the /health probe" },
    { "operation": "get_object", "why": "read manifests and re-read files to verify sha256" },
    { "operation": "list_objects_v2", "why": "discover models and revisions, and back the Library and bucket explorer" },
    { "operation": "presigned GET", "why": "download a single file from the Library or explorer" },
    { "operation": "delete_object / delete_objects", "why": "delete one revision prefix, and explorer deletes" },
    { "operation": "GetObject range reads (Run:ai Model Streamer)", "why": "vLLM streams the weights and reads config and tokenizer straight from the selected prefix" }
  ],
  "b2_key_prefix": "models/",
  "stack": {
    "web": "Next.js 16, React 19, Tailwind v4, shadcn/ui, TanStack Query, Recharts",
    "api": "FastAPI, Python 3.12+, boto3, Pydantic v2, huggingface_hub, httpx; serving: vLLM 0.34.0 (CPU container), Run:ai Model Streamer 0.17.3, PyTorch",
    "storage": "Backblaze B2 (S3-compatible API)",
    "package_manager": "pnpm workspaces"
  },
  "deployment_targets": [],
  "env_vars": [
    { "name": "B2_APPLICATION_KEY_ID", "required": true, "secret": true, "note": "B2 application key ID (**keyID** in the B2 console); the upload key used to publish" },
    { "name": "B2_APPLICATION_KEY", "required": true, "secret": true, "note": "B2 application key (**applicationKey**), shown once at creation; the upload key" },
    { "name": "B2_BUCKET_NAME", "required": true, "secret": false, "note": "bucket unique name (**Bucket Unique Name** in the B2 console)" },
    { "name": "B2_REGION", "required": true, "secret": false, "note": "the region inside the bucket's **Endpoint** (`s3.<region>.backblazeb2.com`); the S3 endpoint and AWS_ENDPOINT_URL are derived from it" },
    { "name": "B2_PUBLIC_URL_BASE", "required": false, "secret": false, "note": "public object base URL, when the bucket is public" },
    { "name": "B2_READ_APPLICATION_KEY_ID", "required": false, "secret": true, "note": "read-only serving key ID passed to vLLM; falls back to the upload key" },
    { "name": "B2_READ_APPLICATION_KEY", "required": false, "secret": true, "note": "read-only serving key passed to vLLM" },
    { "name": "NEXT_PUBLIC_API_URL", "required": false, "secret": false, "note": "separate-origin API only; Next.js inlines it at build time" },
    { "name": "MODELS_ROOT", "required": false, "secret": false, "note": "root of the model/revision prefixes; default models/" },
    { "name": "SERVING_RUNTIME", "required": false, "secret": false, "note": "docker (CPU container, default) or host (vllm serve on PATH, the CUDA path)" },
    { "name": "VLLM_IMAGE", "required": false, "secret": false, "note": "vLLM CPU image tag built by make vllm-image" },
    { "name": "VLLM_PORT", "required": false, "secret": false, "note": "host port of the vLLM OpenAI-compatible API; default 8001" },
    { "name": "VLLM_CONTAINER_NAME", "required": false, "secret": false, "note": "name of the single vLLM container" },
    { "name": "VLLM_DTYPE", "required": false, "secret": false, "note": "vLLM --dtype; default auto" },
    { "name": "VLLM_MAX_MODEL_LEN", "required": false, "secret": false, "note": "vLLM --max-model-len; default 2048" },
    { "name": "VLLM_STARTUP_TIMEOUT_SECONDS", "required": false, "secret": false, "note": "readiness wait; default 600" },
    { "name": "VLLM_CPU_KVCACHE_SPACE", "required": false, "secret": false, "note": "GiB of CPU KV cache inside the container; default 1" },
    { "name": "HF_TOKEN", "required": false, "secret": true, "note": "only for gated or private Hugging Face sources at publish time" }
  ],
  "attribution_token": "b2ai-vllm-model-serving",
  "repo": { "org": "backblaze-b2-samples", "name": "vllm-object-storage-model-serving" },
  "screenshots": []
}
```

If `pnpm gen:check` rejects a field shape (for example the empty
`deployment_targets`), adapt the generator input minimally and record the
deviation; do not change `name`, `slug`, `attribution_token` or `repo`.

## 6. Rename table

| From | To |
|---|---|
| `vibe-coding-starter-kit` (package names, `app_slug`, comments, file-tree and query namespaces, `next.config.ts`, SECURITY and dev-workflows docs, CORS rule id) | `vllm-object-storage-model-serving` |
| `@vibe-coding-starter-kit/web`, `@vibe-coding-starter-kit/shared`, every `pnpm --filter` | `@vllm-object-storage-model-serving/web`, `@vllm-object-storage-model-serving/shared` |
| `Vibe Coding Starter Kit` (`APP_NAME`, `API_TITLE`, `API_DESCRIPTION`, branding check, openapi title) | `vLLM Object Storage Model Serving` |
| `vibe_coding_starter_kit` (any snake case) | `vllm_object_storage_model_serving` |
| `user_agent_extra="b2ai-oss-start"` | `user_agent_extra="b2ai-vllm-model-serving"` |
| the starter-kit `utm_content` value (README, sidebar, doctor) | `utm_content=b2ai-vllm-model-serving` |
| `localStorage` namespace (derived from the slug) | `vllm-object-storage-model-serving` |
| image tags | `vllm-object-storage-model-serving/vllm-cpu:0.34.0` |
| CI workflow name | `vllm-object-storage-model-serving CI` |
| `.env.example` | keeps the four required `B2_*` names, `B2_PUBLIC_URL_BASE` commented, adds the read key pair and the optional vars from section 4 commented with their defaults |
