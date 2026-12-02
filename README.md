<!-- last_verified: 2026-11-28 -->
<!-- gen:begin readme-header -->
# vLLM Object Storage Model Serving

Serve pinned model revisions with vLLM straight from Backblaze B2. Publish an open model at an exact source commit to Backblaze B2 with a SHA-256 manifest, serve it with real vLLM streaming the weights from the B2 prefix through Run:ai Model Streamer, and switch the served revision by changing the prefix and restarting.

Built for developers and AI coding agents: the scaffolding, the storage
wiring and the agent-facing docs are already done, so you start on your
app's own features instead of rebuilding the same shell. Storage is
**[Backblaze B2](https://www.backblaze.com/sign-up/ai-cloud-storage?utm_source=github&utm_medium=referral&utm_campaign=ai_artifacts&utm_content=b2ai-vllm-model-serving)**, integrated through the S3-compatible API.

**What you get out of the box:**
- Full-stack dashboard UI (Next.js 16, React 19, Tailwind v4, shadcn/ui, TanStack Query, Recharts)
- Model Publishing — inspect, publish, verify and delete pinned model revisions
- Model Serving — start vLLM from a B2 prefix and switch revisions by restart
- Prompt Playground — prompt the OpenAI-compatible API and see which revision answered
- Library — models, revisions, files and manifests under the models root
- Bucket Explorer — browse, preview, download and delete any object in the bucket
- Dashboard — models, revisions, stored bytes and serving state
- Settings — theme, prompt defaults and read-only server config
- Backend with a strict layered architecture and structural tests (FastAPI, Python 3.12+, boto3, Pydantic v2, huggingface_hub, httpx; serving: vLLM 0.34.0 (CPU container), Run:ai Model Streamer 0.17.3, PyTorch)
- Agent-optimized docs — your AI coding agent can read the repo and start contributing immediately
<!-- gen:end readme-header -->

<!-- gen:begin readme-screenshots -->
## What it looks like

**Dashboard** — models, revisions and bytes stored on B2, the serving state, recent revisions and the last prompt with the revision that answered.

![Dashboard with model, revision and stored-bytes metrics, serving state, recent revisions and the last prompt](docs/images/dashboard.png)

**Model Revisions** — every pinned revision under its own B2 prefix, with size, license, publish time and which one vLLM is serving.

![Model Revisions table listing two pinned SmolLM2 revisions, one serving](docs/images/model-revisions.png)

**Revision detail** — one revision's source commit, `s3://` prefix, per-file SHA-256 checksums and manifest, with serve, verify and delete actions.

![Revision detail with source commit, S3 URI, per-file SHA-256 checksums and the b2-manifest.json](docs/images/revision-detail.png)

**Serving** — a ready vLLM server streaming weights from the B2 prefix, the revision switcher, a prompt answered by the named revision, and the loader log.

![Serving page with a ready vLLM server, the prompt playground answer and the loader log](docs/images/serving.png)

**Library** — every object under the models root, grouped by model and revision and tagged as weights, tokenizer, config, license or manifest.

![Library listing every object of two revisions grouped by model and revision](docs/images/library.png)
<!-- gen:end readme-screenshots -->

## What it shows

- **Pinned revisions on B2.** An open model is published at an exact source
  commit to its own prefix, `models/<model>/<40-hex commit>/`, file for file,
  with a SHA-256 manifest written last.
- **Real vLLM, weights streamed from the bucket.** `vllm serve s3://<bucket>/<prefix>
  --load-format runai_streamer` loads the weights straight from B2 with Run:ai
  Model Streamer. There is no weight volume and no Hugging Face cache in the
  container.
- **Which revision answered.** Readiness requires vLLM's `/v1/models` root to
  equal the selected `s3://` URI, and every prompt result names the revision.
- **A revision switch is a prefix change.** Pick another revision, the server
  restarts on the new prefix, the same checks run again. No files are copied.

Why B2 here: every pinned revision lives in one bucket you control, served
directly over the S3 API, so a host needs only a read-only key and a prefix to
load an exact model version, with no mirror service and no per-host copy step.

## How it works

```
apps/web (Next.js) ──REST──> services/api (FastAPI, on the host, holds the upload key)
                                 │  publish: Hugging Face @commit -> sha256 -> B2 multipart -> size check -> manifest LAST
                                 │  serve:   docker run vLLM CPU image (linux/arm64), serving key only
                                 ▼
                     vLLM 0.34.0 ── Run:ai Model Streamer 0.17.3 ── S3 range GETs ──> Backblaze B2
```

The control API and the CLI (`make ...`) share one service layer. The vLLM
container receives the serving key as the loader's standard AWS settings,
built from the standard `B2_*` variables and nothing else:

| Loader setting | From |
|---|---|
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | `B2_READ_APPLICATION_KEY_ID` / `B2_READ_APPLICATION_KEY` when set, else the upload key (`pnpm run doctor` warns) |
| `AWS_ENDPOINT_URL` | `https://s3.<B2_REGION>.backblazeb2.com` |
| `AWS_REGION`, `AWS_DEFAULT_REGION` | `B2_REGION` |
| `AWS_EC2_METADATA_DISABLED` | `true` |
| `RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING` | `0` (path-style requests) |
| `RUNAI_STREAMER_S3_TIMEOUT` | `120` (per-chunk retry window; the streamer default disables retries) |
| `AWS_SDK_UA_APP_ID` | `b2ai-vllm-model-serving` |
| `HF_HUB_OFFLINE`, `TRANSFORMERS_OFFLINE` | `1` |

Secrets reach `docker run` as `-e NAME` only; the values live in the child
process environment, never in argv or logs.

## Prerequisites

- **Docker** running natively, with at least 4 GiB of memory for the VM:
  Docker Desktop or Colima on Apple silicon, or Docker on a Linux arm64 host
  (Graviton). The image is `linux/arm64`; never run it under x86 emulation on
  a Mac. For a Linux x86_64 or CUDA host, see [CUDA deployment](#cuda-deployment).
- Node.js >= 20, pnpm >= 10, Python 3.12.
- A **[Backblaze B2 account](https://www.backblaze.com/sign-up/ai-cloud-storage?utm_source=github&utm_medium=referral&utm_campaign=ai_artifacts&utm_content=b2ai-vllm-model-serving)**, one bucket and two application keys:
  an upload key (Read and Write) and a serving key (Read Only, same bucket).
- About 0.6 GB of bucket space for the two demo revisions.

## Quick start

**1. Set up**

```bash
pnpm run setup        # web deps, API venv (no PyTorch), copies .env.example -> .env
make vllm-image       # builds the pinned vLLM CPU image for linux/arm64
```

Use the `pnpm run` form: `setup` and `doctor` are built-in pnpm commands
before pnpm 11.

**2. Add your B2 credentials** to `.env` (from the [B2 dashboard](https://secure.backblaze.com/b2_buckets.htm?utm_source=github&utm_medium=referral&utm_campaign=ai_artifacts&utm_content=b2ai-vllm-model-serving)):

<!-- gen:begin readme-credentials -->
1. **Create a bucket** and an **application key** with `Read and Write`
   permission, then paste each value into `.env`:
   - `B2_APPLICATION_KEY_ID` — B2 application key ID (**keyID** in the B2 console); the upload key used to publish
   - `B2_APPLICATION_KEY` — B2 application key (**applicationKey**), shown once at creation; the upload key
   - `B2_BUCKET_NAME` — bucket unique name (**Bucket Unique Name** in the B2 console)
   - `B2_REGION` — the region inside the bucket's **Endpoint** (`s3.<region>.backblazeb2.com`); the S3 endpoint and AWS_ENDPOINT_URL are derived from it

   B2 shows an application key once, at creation. The optional variables are
   documented in `.env.example` and in the delivery runbooks.
<!-- gen:end readme-credentials -->

Then add the serving key as `B2_READ_APPLICATION_KEY_ID` and
`B2_READ_APPLICATION_KEY` (create it with **Read Only** access to the same
bucket). See the docs for [creating a bucket](https://www.backblaze.com/docs/cloud-storage-create-and-manage-buckets) and [creating app keys](https://www.backblaze.com/docs/cloud-storage-create-and-manage-app-keys).

**3. Run the demo from the terminal**

```bash
make demo
```

It publishes revision A of `HuggingFaceTB/SmolLM2-135M-Instruct` (skipped if
already there), starts vLLM from its B2 prefix, prints one prompt and its
answer with the revision that produced it, and stops the server. On a CPU
laptop the first ready takes about 1.5 to 4 minutes, mostly streaming 270 MB
of weights.

**4. Or use the app**

```bash
pnpm dev
```

Web at `localhost:3000`, API at `localhost:8000` (Swagger UI at `/docs`). Opening the web on `127.0.0.1:3000` works too: the API's CORS default and Next's `allowedDevOrigins` cover both loopback names.
`pnpm dev` runs `pnpm run doctor` first. Then: **Model Revisions** ->
**Publish demo revisions**, open a revision -> **Serve this revision**, and send
a prompt on **Serving**. Pick revision B there to switch.

Local scripts run on macOS, Linux and WSL2; see
[docs/verification.md](docs/verification.md#local-environments).

## Key layout and manifest

```
models/<model>/<revision>/config.json, generation_config.json
models/<model>/<revision>/model.safetensors          (or shards + index)
models/<model>/<revision>/tokenizer.json, tokenizer_config.json, special_tokens_map.json, vocab.json, merges.txt
models/<model>/<revision>/README.md                  (model card with the license; LICENSE* when the source ships one)
models/<model>/<revision>/b2-manifest.json           (written LAST)
```

`<model>` is a slug of the repo id (`smollm2-135m-instruct`); `<revision>` is
the full 40-hex source commit. `MODELS_ROOT` (default `models/`) moves the
whole tree. The manifest records the source repo and commit, the license, and
`path`, `size_bytes` and `sha256` for every file, plus the publisher
(`b2ai-vllm-model-serving`). The vLLM loader ignores the extra manifest file in
the prefix (confirmed by the trial).

## Publish safety rule

Resolve the commit -> check the license and required files (`config.json`, at
least one `*.safetensors`, a tokenizer) -> download into a temp dir -> hash
every file -> upload every file (multipart) -> `head_object` size check per
file -> write `b2-manifest.json` **last** -> delete the temp dir.

- A prefix without a manifest is shown as **Incomplete**; serve and verify refuse it.
- Publishing a revision that already has a manifest returns 409 unless `force`.
- Only safetensors weights are published; `*.bin`, `*.pt`, `*.pth`, `*.ckpt`
  and `*.gguf` never reach the bucket, so no pickle format is ever loaded.
- **Verify checksums** re-reads every file from B2 (with the serving key) and
  compares sha256 and size with the manifest.

## Revision switch

Switching serves another revision by stopping the container and starting a new
one on the new `s3://` prefix. The API then checks `/v1/models` again (root must
equal the new URI) and that the manifest's source commit is the selected one.
Delete is the only other mutation: it asks for the 7-character short revision,
is refused while that revision is served, and removes only that prefix.

The two demo revisions ship **identical weights**: every commit of
SmolLM2-135M-Instruct has the same `model.safetensors`, so A and B differ in the
model card and `tokenizer_config.json` (the model max length update). The switch
is a revision switch with identical weights; the same mechanism applies to any
two commits.

## User-agent coverage

Observed in the trial and the self-test by pointing the loader at a local
capture endpoint (`services/api/scripts/ua_probe.py`, dummy credentials):

| Client | User-Agent observed | Carries `b2ai-vllm-model-serving` |
|---|---|---|
| This app's boto3 clients (publish, verify, Library, explorer) | `... Botocore/... b2ai-vllm-model-serving` via `user_agent_extra` | yes |
| boto3 inside vLLM (lists the prefix, pulls config and tokenizer) | `Boto3/1.44.3 ... app/b2ai-vllm-model-serving Botocore/1.44.3` | yes, via `AWS_SDK_UA_APP_ID` |
| Run:ai native S3 client (streams the safetensors byte ranges) | `CRTS3NativeClient/1.3.1 platform/unknown` | **no** |

The native client does not pick up `AWS_SDK_UA_APP_ID` and exposes no
user-agent setting, so the weight-streaming requests are not attributed. This
sample does not claim complete loader attribution.

## CUDA deployment

The validated path is the CPU container. On a Linux host with an NVIDIA GPU:

```bash
pip install vllm==0.34.0 -r services/vllm/requirements.txt   # runai-model-streamer[s3]==0.17.3
SERVING_RUNTIME=host pnpm dev                                # or: SERVING_RUNTIME=host make serve FIXTURE=a
```

`SERVING_RUNTIME=host` runs `vllm serve` from the host `PATH` with the same
arguments and loader environment; vLLM selects the GPU itself. Device rule: CPU
by default, CUDA when the host runtime has a GPU. Apple MPS is not a vLLM
backend, so the Mac path is CPU in Docker. The CUDA path is documented, not
validated by this sample's runs. Without a GPU and without an arm64 machine,
use a Linux x86_64 CPU host with AVX512: point `VLLM_IMAGE` at an image built
from vLLM's own x86 CPU image and set `VLLM_PLATFORM=linux/amd64`, or install
vLLM on the host and use `SERVING_RUNTIME=host`. Never run either image under
emulation on a Mac. Image details: [services/vllm/README.md](services/vllm/README.md).

## Model revisions and licenses

Both from `HuggingFaceTB/SmolLM2-135M-Instruct`, license **apache-2.0** (model
card metadata at each commit; the card is published as the license text).
Pinned in `fixtures/models.yaml`. Weights are never committed to this repo.

| | Commit | Date | Changed file sha256 (others identical) |
|---|---|---|---|
| A | `5a33ba103645800d7b3790c4448546c1b73efc71` | 2024-11-05 | `README.md` 5366f8d2..., `tokenizer_config.json` a27f638b... |
| B | `12fd25f77366fa6b3b4b768ec3050bf629380bac` | 2025-09-22 | `README.md` 4f97533a..., `tokenizer_config.json` 4ec77d44... |

Shared by both: `model.safetensors` (269,060,552 bytes)
`5af571cbf074e6d21a03528d2330792e532ca608f24ac70a143f6b369968ab8c`,
`config.json` `8eb740e8...`, `tokenizer.json` `9ca9acdd...`; full per-file list
in `fixtures/models.yaml`.

## Validation record

CPU evidence, Apple M4 Max (macOS 26.7.3), Docker 29.5 on Colima (linux/aarch64,
4 CPUs, 4 GiB), image built from
`vllm/vllm-openai-cpu:v0.34.0-arm64@sha256:b520027f...` with vLLM 0.34.0,
PyTorch 2.14.0+cpu, runai-model-streamer 0.17.3, dtype `bfloat16`.
Serving ran on the upload-key fallback (no read-only key was available in the
test environment).

| Run | Result | What it showed |
|---|---|---|
| `make trial`, 2026-11-28 (first attempts) | failed, then fixed | `/dev/shm` 64 MiB too small -> `--shm-size 1g`; 1 GiB KV cache did not fit the 4 GiB VM -> fractional `VLLM_CPU_KVCACHE_SPACE`, 0.5 GiB default; one transient "File access error" at 52% of the stream -> `RUNAI_STREAMER_S3_TIMEOUT=120` |
| `make trial`, 2026-11-28 14:52 UTC | passed | revision A ready from `s3://.../models/smollm2-135m-instruct/5a33ba1.../`; streamer loaded 272/272 tensors in 203 s; `/v1/models` root equals the URI; no weight file in the container; completion returned; missing prefix and denied key both failed startup |
| `make test`, 2026-11-28 15:02 UTC | passed (8 min 10 s) | both revisions published under `selftest/20261128T150243Z/` and re-verified by sha256; A ready in 98 s (weights 30 s), switched to B, ready in 100 s (weights 32 s); one completion from each; negative checks passed; 20 keys deleted, prefix empty afterwards |

## Core features

<!-- gen:begin readme-core-features -->
- [Model Publishing](docs/features/model-publishing.md) — inspect, publish, verify and delete pinned model revisions
- [Model Serving](docs/features/model-serving.md) — start vLLM from a B2 prefix and switch revisions by restart
- [Prompt Playground](docs/features/prompt-playground.md) — prompt the OpenAI-compatible API and see which revision answered
- [Library](docs/features/library.md) — models, revisions, files and manifests under the models root
- [Bucket Explorer](docs/features/file-browser.md) — browse, preview, download and delete any object in the bucket
- [Dashboard](docs/features/dashboard.md) — models, revisions, stored bytes and serving state
- [Settings](docs/features/settings.md) — theme, prompt defaults and read-only server config
<!-- gen:end readme-core-features -->
- Prompt defaults and theme on Settings, plus a read-only Server card (runtime, image, versions, read-only key status).
- Typed error bodies with a stable `code` (`manifest_exists`, `incomplete_revision`, `not_ready`, ...).
- `/health` reports B2 connectivity, the serving state and Docker availability; `/metrics` is Prometheus format.

## Commands

<!-- gen:begin readme-commands -->
| Command | What it does |
| --- | --- |
| `pnpm run setup` | One-time cold start: copy `.env.example` → `.env` (only if missing), install workspace deps, create the backend venv, install locked API deps |
| `pnpm dev` | Start frontend + backend (runs the `pnpm run doctor` preflight first) |
| `pnpm wait-ready` | Block until the running web + API answer, print one line, exit 0/1 — use instead of sleeping before driving the app |
| `pnpm contract:export` | Export the FastAPI OpenAPI contract into `docs/api/openapi.json` |
| `pnpm contract:check` | Verify the exported contract and the generated client routes agree, both ways |
| `pnpm gen:api` | Regenerate the shared types, the client route registry and the query-key factory from the exported contract |
| `pnpm gen:docs` | Regenerate the marker-delimited doc regions from `docs/exec-plans/sample.json` |
| `pnpm gen:check` | Fail if any generated file or doc region is stale (first step of `pnpm verify:web`) |
| `pnpm verify` | Credential-free pre-PR suite — runs `check:agent-docs`, `verify:api`, then `verify:web` |
| `pnpm verify:full` | `pnpm verify` plus Playwright E2E; needs a live local stack, real `.env`, a free web port, and Chromium |
| `pnpm test:verify` | Run throwaway verification specs from `apps/web/e2e/verify/` against the app, with the shared browser fixtures |
<!-- gen:end readme-commands -->

Sample-specific targets (see [docs/dev-workflows.md](docs/dev-workflows.md#serving-image-makefile-and-live-checks)):
`make vllm-image`, `make trial`, `make publish`, `make serve`, `make switch`,
`make prompt`, `make verify-revision`, `make stop`, `make demo`, and `make test`
(the live end-to-end check). `pnpm trial`, `pnpm demo` and `pnpm selftest` are
the same through pnpm.

`pnpm verify` is the credential-free gate before a PR: `pnpm check:agent-docs`,
`pnpm verify:api` (backend lint, tests, structure) and `pnpm verify:web`
(generator drift, lint, unit tests, typecheck and build). It needs
`services/api/.venv` from `pnpm run setup`, but no B2 credentials, Docker or
browser. `pnpm verify:full` adds Playwright. Full reference:
[docs/dev-workflows.md](docs/dev-workflows.md#commands) and
[docs/verification.md](docs/verification.md).

## Deployment

<!-- gen:begin readme-deploy-button -->
_This app does not ship a one-click deploy button._
<!-- gen:end readme-deploy-button -->

There is no serverless target: serving needs Docker or a GPU host, so this
app has no deployment target. `infra/vercel/` and `infra/railway/` remain only
as the starter kit's frozen reference runbooks. Run it locally, or on a GPU host
as in [CUDA deployment](#cuda-deployment). The API has no authentication; keep
it on localhost or a private network.

## Documentation Map

<!-- gen:begin readme-doc-map -->
| Doc | Purpose |
| --- | --- |
| [AGENTS.md](AGENTS.md) | Agent table of contents — start here |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System layout, layering, data flows |
| [docs/features/](docs/features/) | Feature docs (model publishing, model serving, prompt playground, library, bucket explorer, dashboard, settings) |
| [docs/design-system.md](docs/design-system.md) | Design tokens, primitives, loader, error/empty states |
| [docs/app-workflows.md](docs/app-workflows.md) | User journeys |
| [docs/dev-workflows.md](docs/dev-workflows.md) | Engineering workflows, command index, releases |
| [docs/verification.md](docs/verification.md) | What each gate checks, and failure recovery |
| [docs/frontend-conventions.md](docs/frontend-conventions.md) | Frontend conventions, screens, data fetching |
| [docs/SECURITY.md](docs/SECURITY.md) | Security principles |
| [docs/RELIABILITY.md](docs/RELIABILITY.md) | Reliability expectations |
| [docs/api/openapi.json](docs/api/openapi.json) | The checked-in API contract the client seam is generated from |
| [docs/exec-plans/](docs/exec-plans/) | Execution plans, tech debt, and the sample manifest |
<!-- gen:end readme-doc-map -->

## Related samples

- [b2-model-training-reference-architectures](https://github.com/backblaze-b2-samples/b2-model-training-reference-architectures):
  training data streaming, checkpointing and model registration on B2; this
  sample covers the serving end of that lifecycle.
- [hf-cache-sync](https://github.com/backblaze-labs/hf-cache-sync):
  syncs a local Hugging Face cache with B2, a complement for tools that read
  from the cache rather than from `s3://`.

When your clients expect the Hugging Face Hub API (they call
`from_pretrained` or `snapshot_download` and cannot take an `s3://` path), a
Hub-compatible mirror reached through `HF_ENDPOINT` fits better than loading
directly from S3 as this sample does. See
[b2-hf-model-mirror](https://github.com/backblaze-b2-samples/b2-hf-model-mirror),
which serves pinned Hugging Face model revisions from B2 behind a Hub-compatible
endpoint, so `huggingface_hub`, Transformers or vLLM download through
`HF_ENDPOINT`.

## FAQ

**Does vLLM copy the model to local disk first?**
No weights are copied. vLLM pulls the small config and tokenizer files into
its own cache directory and streams the safetensors tensors from B2 into
memory; the trial checks that no `*.safetensors` file exists in the container.

**Can I use my own model?**
Yes, any public (or `HF_TOKEN`-accessible) Hugging Face repo whose commit has
`config.json`, safetensors weights, a tokenizer and a declared license. Larger
models need more memory than the CPU demo VM, or a GPU host.

**Is this a benchmark?**
No. Load times above are evidence that the path works, not performance claims.

**Does it work on Windows?**
Through WSL2 with Docker, on an arm64 machine or with the CUDA host path.

## Maintenance and support

Backblaze maintains this open-source sample to help developers get started with
B2. Report repository defects and feature requests through
[GitHub Issues](https://github.com/backblaze-b2-samples/vllm-object-storage-model-serving/issues);
for B2 account, billing, service or API help, use
[Backblaze Support](https://www.backblaze.com/help). The sample is not covered by
the Backblaze service level agreement, and no SLA is provided for the
repository software.

## Contributing

Start with [AGENTS.md](AGENTS.md). For local commit hooks, follow
[the pre-commit workflow](docs/verification.md#pre-commit).

## License

MIT License, see [LICENSE](LICENSE). The demo model is Apache-2.0
(HuggingFaceTB/SmolLM2-135M-Instruct); its weights are downloaded at publish
time and never committed here.
