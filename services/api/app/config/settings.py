import json
from pathlib import Path

from pydantic_settings import BaseSettings

# The B2 configuration contract, declared once as data. `scripts/doctor.mjs`
# parses this same file, so the preflight check cannot drift from the server it
# is checking (it used to keep its own copy behind a "keep in sync" comment).
# The file sits inside this package, so it ships with every deploy shape
# (Railway and Vercel both root at services/api) rather than needing a repo root.
_B2_VARS_PATH = Path(__file__).resolve().parent / "b2_required_vars.json"
_B2_VARS = json.loads(_B2_VARS_PATH.read_text(encoding="utf-8"))

# (settings attribute, env var name) pairs the server refuses to start without.
REQUIRED_B2_SETTINGS: tuple[tuple[str, str], ...] = tuple(
    (entry["setting"], entry["env"]) for entry in _B2_VARS["required"]
)
# The exact placeholder strings .env.example ships. A copied-but-unedited file
# passes the "non-empty" check above and then 403s on every B2 call.
PLACEHOLDER_VALUES: frozenset[str] = frozenset(
    entry["placeholder"] for entry in _B2_VARS["required"] if entry.get("placeholder")
)


class Settings(BaseSettings):
    # Standard B2 names (B2_APPLICATION_KEY_ID, B2_APPLICATION_KEY,
    # B2_BUCKET_NAME, B2_REGION, B2_PUBLIC_URL_BASE) bind case-insensitively to
    # these fields. Declared with empty defaults so importing the app never
    # raises; main.py fails fast at startup instead.
    b2_application_key_id: str = ""
    b2_application_key: str = ""
    b2_bucket_name: str = ""
    b2_region: str = ""
    b2_public_url_base: str = ""

    # Slug for anything that must be namespaced per app — today the B2 CORS
    # rule ID in scripts/setup_b2_cors.py. Python cannot import the frontend's
    # app-config.ts, so this is the backend's declaration of the same slug:
    # keep it equal to the package name, and derive identifiers from it rather
    # than writing a second name a rename sweep has to know about.
    app_slug: str = "vllm-object-storage-model-serving"

    api_port: int = 8000
    # Interactive API docs (/docs, /redoc, /openapi.json). On by default for
    # local dev and starter-kit exploration; set false to hide the full API
    # surface in production.
    enable_docs: bool = True
    # Explicit allowlist by default — covers Next on :3000 and the
    # fallback :3001 it picks if 3000 is busy, under both loopback names
    # (a page opened on 127.0.0.1 is a different origin from localhost).
    # Production deploys should override with the exact frontend origin.
    api_cors_origins: str = (
        "http://localhost:3000,http://localhost:3001,"
        "http://127.0.0.1:3000,http://127.0.0.1:3001"
    )
    # Optional dev-only escape hatch: a regex that matches additional
    # allowed origins. Empty by default — set this to e.g.
    # `^http://localhost:\d+$` to accept any localhost port without
    # listing each one. NEVER ship this to production.
    api_cors_origin_regex: str = ""

    # Size ceiling for the bucket explorer's on-demand checksum detail
    # (GET /files-by-key/detail buffers the object in memory). Model weights
    # above it are verified through the revision manifest instead.
    max_file_size: int = 100 * 1024 * 1024  # 100MB

    # Optional confinement for key-addressed reads/deletes. Empty by default so
    # the by-key routes accept any key shape (they deliberately support nested
    # folders and reserved-word segments). Point a fork at a bucket shared with
    # other data? Set to e.g. "uploads/" to restrict all key ops to app uploads.
    allowed_key_prefix: str = ""

    # Full-bucket listing cache (repo/list_cache.py). Both /files and
    # /files/stats need every object, and paginating a 16k-object bucket takes
    # ~8-20s, so one scan is shared. Entries older than the TTL are still
    # served *immediately* while a background thread refreshes them
    # (stale-while-revalidate), so only the very first scan can make a user
    # wait. Uploads and deletes invalidate the cache outright, so the app's own
    # writes are never served stale — only bucket changes made elsewhere can lag
    # by up to this TTL.
    list_cache_ttl_seconds: float = 300.0
    # Scan the bucket once at startup so the first page view doesn't pay for the
    # cold scan. Set false for offline dev or when startup must not touch B2.
    warm_list_cache_on_startup: bool = True

    # Rate limiting (per client IP, per 60s window). In-process per replica —
    # documented in docs/RELIABILITY.md; horizontal scaling needs a shared
    # store (e.g. Redis). Writes/downloads get the tighter cap.
    rate_limit_per_minute: int = 120
    # Covers uploads, deletes, downloads and previews — kept generous enough
    # that a normal browsing/upload session doesn't trip it.
    rate_limit_write_per_minute: int = 60
    # GET /serving, /serving/logs and /publish-jobs[/{id}] read in-process state
    # (no B2 call) and are what the UI polls every 1-3s during a publish or a
    # vLLM start; their own budget keeps that polling off the 'read' tier.
    rate_limit_status_per_minute: int = 600

    # Small durable counters (downloads, etc). Relative paths resolve against
    # the repo root (see repo/counter.py). Point at a persistent volume in
    # production if you care about surviving restarts.
    #
    # It must stay OUTSIDE services/api/: that is the directory `uvicorn
    # --reload` watches in dev, so a counter file there means every download
    # writes into the reloader's watch tree. Today uvicorn only restarts for
    # `*.py`, so the writes surface as misleading "N changes detected" log noise
    # on every download — but a single added `--reload-include` would turn a
    # normal user action into an API restart that drops in-flight requests.
    download_count_file: str = ".data/download_count.json"

    # --- Model storage and serving ---------------------------------------
    # Optional read-only serving key. The vLLM container receives ONLY this
    # key; when unset it falls back to the upload key (doctor warns).
    b2_read_application_key_id: str = ""
    b2_read_application_key: str = ""
    # Root of every <model>/<revision>/ prefix this app writes.
    models_root: str = "models/"
    # docker: the pinned linux/arm64 CPU image (validated path).
    # host: `vllm serve` from PATH on a Linux CUDA host (vLLM picks the GPU).
    serving_runtime: str = "docker"
    vllm_image: str = "vllm-object-storage-model-serving/vllm-cpu:0.34.0"
    # `docker run --platform` for the serving container. linux/arm64 is the
    # validated image; linux/amd64 only with vLLM's x86 CPU image on an
    # x86_64 host with AVX512 (never under emulation on a Mac).
    vllm_platform: str = "linux/arm64"
    vllm_port: int = 8001
    vllm_container_name: str = "vllm-object-storage-model-serving"
    vllm_dtype: str = "auto"
    vllm_max_model_len: int = 2048
    vllm_startup_timeout_seconds: float = 600.0
    # GiB of CPU KV cache (fractions allowed), passed to vLLM as
    # --kv-cache-memory-bytes. vLLM's own VLLM_CPU_KVCACHE_SPACE is whole GiB
    # only, and 1 GiB does not fit next to the engine in a 4 GiB Docker VM
    # (trial: 0.95 GiB free). A 2048-token SmolLM2 sequence needs ~50 MB.
    vllm_cpu_kvcache_space: float = 0.5
    # Pinned engine versions, reported by GET /settings/server and recorded in
    # evidence. They match services/vllm/Dockerfile and requirements.txt.
    vllm_version: str = "0.34.0"
    streamer_version: str = "0.17.3"
    # Only for gated or private Hugging Face sources at publish time.
    hf_token: str = ""
    # Per-session loader logs and publish staging live under the repo's
    # .local/ (gitignored), outside the uvicorn --reload watch tree.
    local_state_dir: str = ".local"

    # `extra: ignore` because the repo-root env file is shared: it also carries
    # frontend and script variables, and — after the rename to the standard B2
    # names — an older file still carrying the previous ones. pydantic-settings
    # forbids unknown keys by default, which turns any of those into a
    # ValidationError at import time. That would replace main.py's actionable
    # "missing required B2 configuration" startup message with a traceback, so
    # unknown keys are ignored here and the required set is validated there.
    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "extra": "ignore",
    }

    @property
    def endpoint_url(self) -> str:
        """B2's S3-compatible endpoint for this bucket's region.

        Derived from `B2_REGION`, never configured separately: one region and
        one endpoint string are two sources of truth that can disagree, and the
        endpoint is fully determined by the region. A non-standard endpoint (an
        S3 proxy, or another S3-compatible service) is a deliberate one-line
        edit here rather than an environment variable.
        """
        return f"https://s3.{self.b2_region}.backblazeb2.com"

    @property
    def local_state_path(self) -> Path:
        """`local_state_dir` resolved against the repo root (see repo/counter.py)."""
        p = Path(self.local_state_dir)
        if p.is_absolute():
            return p
        parents = Path(__file__).resolve().parents
        # config/ -> app/ -> api/ -> services/ -> repo root
        anchor = parents[4] if len(parents) > 4 else parents[2]
        return anchor / p

    @property
    def read_key_configured(self) -> bool:
        return bool(self.b2_read_application_key_id and self.b2_read_application_key)

    @property
    def cors_origins(self) -> list[str]:
        # Drop empties so a trailing comma or API_CORS_ORIGINS="" doesn't yield
        # a stray "" origin.
        return [o.strip() for o in self.api_cors_origins.split(",") if o.strip()]


settings = Settings()
