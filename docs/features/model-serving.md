<!-- last_verified: 2026-11-28 -->
# Feature: Model Serving

## Purpose
Start real vLLM directly from a B2 revision prefix with Run:ai Model Streamer, confirm which revision it loaded, and switch revisions by changing the prefix and restarting.

## Used By
- UI: `/serving` (status, serve or switch form, loader log), revision detail "Serve this revision"
- API: `GET /serving`, `POST /serving` (202, start or switch), `DELETE /serving`, `GET /serving/logs`, `GET /settings/server`
- CLI: `make serve`, `make switch`, `make stop`, `make trial`, `make test`

## Core Functions
- `services/api/app/service/serving.py`: `ServingManager.start()` (manifest check, stop, start, readiness wait), `status()` (rehydrates from container labels), `stop()`, `logs()`
- `services/api/app/service/serving_env.py`: `loader_env()` (the B2 -> loader mapping), `vllm_args()`, `redact()`
- `services/api/app/repo/vllm_runtime.py`: `DockerRuntime` (default) and `HostRuntime` (CUDA host)
- `services/api/app/repo/vllm_client.py`: `/health`, `/v1/models`, `/v1/chat/completions`
- `services/vllm/Dockerfile`: the pinned linux/arm64 CPU image

## Canonical Files
- Serving state machine: `services/api/app/service/serving.py`
- Environment mapping: `services/api/app/service/serving_env.py`

## Inputs
- `model`, `revision`: a complete revision (its manifest exists)
- Environment: `SERVING_RUNTIME`, `VLLM_IMAGE`, `VLLM_PORT`, `VLLM_CONTAINER_NAME`, `VLLM_DTYPE`, `VLLM_MAX_MODEL_LEN`, `VLLM_STARTUP_TIMEOUT_SECONDS`, `VLLM_CPU_KVCACHE_SPACE`, the serving key (`B2_READ_APPLICATION_KEY_ID`/`KEY`, else the upload key)

## Outputs
- One container (`docker run -d --platform linux/arm64 --shm-size 1g`) running `vllm serve s3://<bucket>/<prefix> --load-format runai_streamer --served-model-name <model> --max-model-len <n> --dtype <d> --kv-cache-memory-bytes <b>`
- `ServingStatus`: state `stopped | starting | ready | failed`, selected `s3_uri`, `loaded_root` from `/v1/models`, manifest source revision, versions, error
- Loader log per session in `.local/serving/<session-id>/vllm.log`, credentials redacted

## Flow
- Refuse a revision without a manifest (409 `incomplete_revision`)
- Stop any running container (one at a time), then start the new one with the loader environment; secrets are passed as `-e NAME` with values only in the docker CLI's environment
- Poll vLLM `/health`, then `/v1/models`; `ready` only when `root` equals the selected `s3://` URI (a different root stops the server and fails the session)
- A switch is the same call with another revision: stop, start, re-check root and manifest source revision
- Container labels carry model, revision, URI and session id, so the CLI and the API see the same session

## Edge Cases
- Missing prefix or denied key -> vLLM exits during startup -> `failed` with the exit code (both are live negative checks)
- Process exits after `ready` -> `failed` ("vLLM process exited")
- Not ready within `VLLM_STARTUP_TIMEOUT_SECONDS` -> container stopped, `failed`
- Docker's 64 MiB `/dev/shm` default -> engine fails; the runtime always passes `--shm-size 1g`
- A transient ranged-read error -> retried per chunk within `RUNAI_STREAMER_S3_TIMEOUT=120` seconds instead of aborting the load
- `SERVING_RUNTIME=host`: no container, no labels; state lives in the API process only

## UX States
- Stopped: explanation and the serve form
- Starting: badge, selected prefix, "waiting for /v1/models", log polling every 3s
- Ready: loaded root, source commit, versions; prompt playground enabled
- Failed: error text and the saved loader log

## Verification
- Test files: `services/api/tests/test_serving_env.py`, `services/api/tests/test_serving_state.py`, `services/api/tests/test_log_redaction.py`, `services/api/tests/test_user_agent.py`, `apps/web/src/lib/revision-format.test.ts`, `apps/web/e2e/revisions.spec.ts`
- Required cases: env mapping and read-key preference, secrets never in argv, ready only on matching root, switch stops then starts, exit and timeout fail, incomplete revision refused
- Focused verify command: `pnpm test:api`
- Default pre-PR verify command: `pnpm verify`
- Full local verify command: `make trial` and `make test` (real B2, Docker, vLLM)
- Pass criteria: offline tests green; `make test` serves A, switches to B, both answer, negative checks fail startup

## Related Docs
- [README.md](../../README.md)
- [ARCHITECTURE.md](../../ARCHITECTURE.md)
- [docs/app-workflows.md](../app-workflows.md)
- [Prompt Playground](prompt-playground.md)
