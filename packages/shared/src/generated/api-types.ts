// GENERATED FILE — DO NOT EDIT.
//
// Written by `pnpm gen:api` from:
//   docs/api/openapi.json
//
// Hand edits are discarded by the next `pnpm gen:api`. `pnpm gen:check`
// (part of `pnpm verify:web`) fails while this file disagrees with the
// contract. To change what is here, change the FastAPI route or Pydantic
// model and re-run `pnpm contract:export && pnpm gen:api`.

/** One day's upload count, for the dashboard activity chart. */
export interface DailyUploadCount {
  date: string;
  uploads: number;
}

/** Acknowledgement that one object was removed from the bucket. */
export interface DeleteFileResponse {
  deleted: boolean;
  key: string;
}

export interface DeleteRevisionResult {
  deleted_keys: string[];
}

/**
 * Typed JSON body for every error response. The shape mirrors FastAPI's
 * `HTTPException` default (`{"detail": ...}`) so the frontend api-client
 * can read `.detail` uniformly for every error status, whether the failure
 * was a deliberate `HTTPException` or an uncaught exception converted to a
 * 500 by the catch-all middleware. `code` is a stable machine-readable
 * reason (e.g. `manifest_exists`, `not_ready`) set by the app's own
 * errors; it is absent on framework errors.
 */
export interface ErrorResponse {
  /** Stable error code. */
  code?: string | null;
  detail?: string;
}

/** One stored object as the file list and the by-key metadata route see it. */
export interface FileMetadata {
  content_type: string;
  filename: string;
  folder: string;
  key: string;
  size_bytes: number;
  size_human: string;
  uploaded_at: string;
  /**
   * Public object URL, set only when B2_PUBLIC_URL_BASE is configured and
   * the bucket is public. Null otherwise — the UI asks for a presigned URL
   * instead.
   */
  url: string | null;
}

/**
 * Checksums recomputed on demand by re-reading a stored object
 * (size-capped).
 */
export interface FileMetadataDetail {
  extension: string;
  filename: string;
  md5: string;
  mime_type: string;
  sha256: string;
  size_bytes: number;
  size_human: string;
  uploaded_at: string;
}

/** A short-lived presigned GET for downloading or previewing one object. */
export interface FileUrlResponse {
  /**
   * Presigned GET URL. Download URLs force an attachment disposition;
   * preview URLs are signed inline so a PDF renders in place.
   */
  url: string;
}

export interface HTTPValidationError {
  detail?: ValidationError[];
}

/**
 * Liveness plus B2 reachability and the serving runtime's state. The route
 * answers HTTP 200 even when B2 is unreachable, so a caller must read
 * `b2_connected` rather than trusting the status code.
 */
export interface HealthStatus {
  /** True when the bucket answered a cheap head request. */
  b2_connected: boolean;
  /** True when the Docker CLI answered (needed by SERVING_RUNTIME=docker). */
  docker_available: boolean;
  /** stopped | starting | ready | failed: the vLLM serving session. */
  serving_state: string;
  /** "healthy" when B2 answered, else "degraded". */
  status: string;
}

export interface LibraryEntry {
  key: string;
  kind: string;
  last_modified: string;
  model: string;
  path: string;
  revision: string;
  size_bytes: number;
}

/** ``b2-manifest.json``, written LAST into a revision prefix. */
export interface Manifest {
  files: ManifestFile[];
  license: ManifestLicense;
  model: string;
  prefix: string;
  published_at: string;
  publisher: ManifestPublisher;
  schema_version: number;
  source: ManifestSource;
  total_bytes: number;
}

export interface ManifestFile {
  path: string;
  sha256: string;
  size_bytes: number;
}

export interface ManifestLicense {
  files: string[];
  /** SPDX-style id from the model card. */
  id: string | null;
}

export interface ManifestPublisher {
  app: string;
  user_agent: string;
}

export interface ManifestSource {
  repo_id: string;
  /** The full 40-hex source commit. */
  revision: string;
  type: string;
}

export interface ModelSummary {
  model: string;
  repo_id: string | null;
  revision_count: number;
  total_bytes: number;
}

export interface PromptRequest {
  max_tokens?: number;
  prompt: string;
  temperature?: number;
}

export interface PromptResult {
  completion_tokens: number;
  finish_reason: string | null;
  latency_ms: number;
  loaded_root: string;
  model: string;
  prompt_tokens: number;
  revision: string;
  served_model_name: string;
  source_revision: string | null;
  text: string;
}

export interface PublishJob {
  bytes_done: number;
  bytes_total: number;
  error: string | null;
  files_done: number;
  files_total: number;
  finished_at: string | null;
  job_id: string;
  model: string;
  revision: string;
  started_at: string;
  state: string;
}

export interface PublishRequest {
  /** Replace an existing manifest. */
  force?: boolean;
  /** Defaults to a slug of the repo id. */
  model?: string | null;
  repo_id: string;
  revision: string;
}

export interface RevisionDetail {
  /** True only when b2-manifest.json exists in the prefix. */
  complete: boolean;
  file_count: number;
  files: RevisionFile[];
  is_serving: boolean;
  license: string | null;
  manifest: Manifest | null;
  model: string;
  prefix: string;
  published_at: string | null;
  repo_id: string | null;
  revision: string;
  s3_uri: string;
  total_bytes: number;
}

export interface RevisionFile {
  path: string;
  sha256: string | null;
  size_bytes: number;
}

export interface RevisionSummary {
  /** True only when b2-manifest.json exists in the prefix. */
  complete: boolean;
  file_count: number;
  is_serving: boolean;
  license: string | null;
  model: string;
  prefix: string;
  published_at: string | null;
  repo_id: string | null;
  revision: string;
  s3_uri: string;
  total_bytes: number;
}

export interface ServeRequest {
  model: string;
  revision: string;
}

export interface ServerConfig {
  attribution_token: string;
  models_root: string;
  read_key_configured: boolean;
  serving_runtime: string;
  streamer_version: string;
  vllm_image: string;
  vllm_port: number;
  vllm_version: string;
}

export interface ServingLogs {
  lines: string[];
  session_id: string | null;
}

export interface ServingStatus {
  error: string | null;
  image: string | null;
  /** The `root` vLLM reports in /v1/models for the served model. */
  loaded_root: string | null;
  model: string | null;
  ready_at: string | null;
  revision: string | null;
  runtime: string;
  /** The s3:// prefix vLLM was started with. */
  s3_uri: string | null;
  served_model_name: string | null;
  session_id: string | null;
  /** Source commit recorded in the served revision's manifest. */
  source_revision: string | null;
  started_at: string | null;
  state: string;
  streamer_version: string | null;
  vllm_version: string | null;
}

export interface SourceFile {
  included: boolean;
  path: string;
  size_bytes: number;
}

export interface SourceInspectRequest {
  repo_id: string;
  /** A commit (preferred) or a branch. */
  revision: string;
}

export interface SourceInspection {
  files: SourceFile[];
  has_config: boolean;
  has_tokenizer: boolean;
  has_weights: boolean;
  license: string | null;
  publishable: boolean;
  reasons: string[];
  repo_id: string;
  /** The resolved 40-hex commit. */
  revision: string;
}

/**
 * The first bytes of a text object (JSON, Markdown, plain text),
 * size-capped.
 */
export interface TextPreview {
  key: string;
  size_bytes: number;
  /** UTF-8 decoded; undecodable bytes are replaced. */
  text: string;
  /** True when the object is larger than the cap. */
  truncated: boolean;
}

/** Aggregate bucket figures behind the dashboard stat cards. */
export interface UploadStats {
  total_downloads: number;
  total_files: number;
  total_size_bytes: number;
  total_size_human: string;
  uploads_today: number;
}

export interface ValidationError {
  ctx?: Record<string, unknown>;
  input?: unknown;
  loc: (string | number)[];
  msg: string;
  type: string;
}

export interface VerifyFile {
  actual_sha256: string | null;
  expected_sha256: string;
  match: boolean;
  path: string;
  size_actual: number | null;
  size_expected: number;
}

export interface VerifyResult {
  files: VerifyFile[];
  match: boolean;
}
