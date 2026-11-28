<!-- last_verified: 2026-11-28 -->
# Security

Security principles and implementation for the vllm-object-storage-model-serving.

## Trust Boundaries

- **Frontend -> API**: CORS-restricted to configured origins, scoped to `GET/POST/DELETE/OPTIONS`; `allow_credentials` is `False`.
- **API -> B2**: the upload key (`B2_APPLICATION_KEY_ID` + `B2_APPLICATION_KEY`), signature v4. Only the control API and CLI hold it.
- **API -> vLLM container**: only the serving key crosses, as environment values. See [Two keys](#two-keys).
- **vLLM -> B2**: the serving key, through Run:ai Model Streamer and boto3 inside the container.
- **API -> Hugging Face Hub**: public repos at a pinned commit; `HF_TOKEN` only when set (gated or private sources).
- **Client -> B2**: presigned GET URLs for single-file downloads (10-min expiry, `Content-Disposition: attachment`). There is no browser upload path.

## Two keys

- **Upload key** (`B2_APPLICATION_KEY_ID`/`B2_APPLICATION_KEY`): Read and Write on the bucket. Publishes revisions, writes manifests, deletes revision prefixes, backs the bucket explorer.
- **Serving key** (`B2_READ_APPLICATION_KEY_ID`/`B2_READ_APPLICATION_KEY`): create it Read Only, scoped to the same bucket (optionally to the `models/` prefix). It is the only credential the vLLM process receives, mapped to `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`. Verify re-reads files with it too, so a passing verify proves the serving key can read every file.
- When the serving key is unset, serving falls back to the upload key; `pnpm run doctor` warns and the Settings page shows "upload key (set a read-only key)". Use the fallback only for a local trial.

## Secrets never in argv or logs

- `docker run` receives `-e AWS_SECRET_ACCESS_KEY` (the **name**); the value lives only in the environment of the docker CLI child process, so it never appears in `ps`, shell history or `docker inspect` argv. `tests/test_serving_env.py` asserts no key value reaches argv.
- Loader logs are redacted before they are written to `.local/serving/<session-id>/vllm.log` or served by `GET /serving/logs`: exact credential values, `X-Amz-Signature`/`X-Amz-Credential` parameters and `aws_*_key` assignments are replaced (`tests/test_log_redaction.py`).
- Trial and self-test evidence (`.local/trial/`, `.local/selftest/`) never record credentials; the user-agent probe runs with dummy credentials and never logs the `Authorization` header.

## Authentication & Multi-Tenancy

- **No auth by design.** This is a local tool: the API (revisions, serving, library, files) is unauthenticated and bucket-wide. Run it on localhost only; the vLLM port binds to `127.0.0.1`.
- Adding auth to a fork means requiring it on every route **and** scoping listings, revisions and deletes to the caller's own prefixes.

## Model files: safetensors only

- Only top-level `*.safetensors` weights (plus the safetensors index), config, tokenizer, license and model-card files are published. `*.bin`, `*.pt`, `*.pth`, `*.ckpt`, `*.gguf`, `*.pkl`, `*.h5` and nested folders are never downloaded or uploaded, so no pickle-capable format reaches the bucket or the loader.
- Publishing requires a declared license in the model card; the card (and any `LICENSE*` file) is stored in the prefix.
- Every published file has a SHA-256 in the manifest; **Verify checksums** re-reads the bytes from B2 and compares.

## Rate Limiting

- Per-IP fixed-window limiter (`app/runtime/ratelimit.py`), configurable via `RATE_LIMIT_PER_MINUTE` (reads) and `RATE_LIMIT_WRITE_PER_MINUTE` (uploads/deletes/downloads), plus `RATE_LIMIT_STATUS_PER_MINUTE` for the in-process status polls (`GET /serving`, `/serving/logs`, `/publish-jobs`), which make no B2 call. Guards against DoS and Backblaze transaction/egress cost amplification on the unauthenticated endpoints.
- In-process, per replica. Horizontal scaling needs a shared store (e.g. Redis) — see [RELIABILITY.md](RELIABILITY.md).

## File Key Validation

- Explorer keys: empty keys and traversal patterns rejected (`../`, `%2e%2e`, backslashes, null bytes); optional `ALLOWED_KEY_PREFIX` confinement.
- Model keys: built only by `app/types/model_keys.py` from a slug (`^[a-z0-9][a-z0-9.-]{1,62}$`), a 40-hex revision and a safe relative path; `MODELS_ROOT` may not contain `..` (`tests/test_manifest.py`).

## Prefix-scoped deletes

- Deleting a revision requires the 7-character short revision as confirmation, is refused while that revision is starting or served, lists exactly that prefix and deletes only the listed keys (manifest first, so the prefix turns "incomplete" before any weight disappears).
- The self-test writes under `selftest/<run-id>/` and deletes only the keys it wrote, then asserts the run prefix is empty.

## Download Safety

- Presigned URLs force `Content-Disposition: attachment` for downloads; previews are signed `inline`.

## Response Hardening

- Baseline headers on every API response: `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`
- Interactive API docs (`/docs`, `/redoc`, `/openapi.json`) are on by default but can be disabled with `ENABLE_DOCS=false` to hide the API surface in production

## CI Permissions

- `.github/workflows/ci.yml` sets `permissions: contents: read` at the workflow level, so `GITHUB_TOKEN` is read-only in every job. Without an explicit block the token inherits the repository default, which can be read/write — a compromised dependency or action could then push commits or edit issues.
- Widen per job, never at the top level: a job that must write (annotations, PR comments, releases) gets its own `permissions` block scoped to just that need.

## Secrets Management

- All secrets loaded via environment variables (pydantic-settings)
- Never committed to source control
- `.env.example` documents required variables without values

## Dependency and Secret Detection

- [`.github/dependabot.yml`](../.github/dependabot.yml) opens weekly update
  PRs for the root pnpm workspace and `services/api` Python dependencies. Review
  each dependency and lockfile change before merging.
- [`.pre-commit-config.yaml`](../.pre-commit-config.yaml) runs a pinned
  `detect-secrets` hook against staged changes. It is a lightweight local guard,
  not a reason to commit a secret baseline or scan findings. The generated pnpm
  lockfile is excluded because its integrity hashes are not credentials.
- GitHub secret scanning and push protection are provider-level settings. A
  repository or organization administrator should enable them when available;
  their state cannot be enforced by repository files. Do not represent those
  settings as enabled until an administrator confirms them.

## Deployment Configuration

This sample ships no deployment target (serving needs Docker or a GPU host).
On a CUDA host, keep the same rules: the serving process gets only the
read-only key, and the API, vLLM port and logs stay on a private network.
`NEXT_PUBLIC_API_URL` is public build-time configuration and must never contain
a credential.

## Agent Security Rules

- Never commit `.env`, credentials, or API keys
- Never print them either — the canonical rule lives in
  [AGENTS.md §12 — Secret Handling](../AGENTS.md#12-secret-handling) (agents
  read AGENTS.md first); don't restate it here, it only drifts. The link is
  anchored and `pnpm check:agent-docs` verifies that it still resolves, so
  renumbering that section fails the build instead of silently dropping the
  reader at the top of the file
- The user request and trusted repository instructions are authoritative; see
  [AGENTS.md — Instruction Authority](../AGENTS.md#instruction-authority).
- Never weaken validation without explicit instruction
- Never bypass CORS, auth, or input sanitization
- Always validate at system boundaries
