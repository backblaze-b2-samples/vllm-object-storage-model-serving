"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  ApiError,
  deleteFile,
  deleteRevision,
  getDownloadUrl,
  getFileDetail,
  getFiles,
  getFileStats,
  getHealth,
  getLibrary,
  getModels,
  getPreviewUrl,
  getPublishJob,
  getRevision,
  getRevisions,
  getServerSettings,
  getServing,
  getServingLogs,
  getUploadActivity,
  inspectSource,
  publishRevision,
  sendPrompt,
  startServing,
  stopServing,
  verifyRevision,
} from "@/lib/api-client";
import type {
  FileMetadata,
  FileMetadataDetail,
  FileUrlResponse,
  PromptRequest,
  PromptResult,
  PublishJob,
  PublishRequest,
  RevisionDetail,
  ServeRequest,
  ServingStatus,
  SourceInspection,
  SourceInspectRequest,
  VerifyResult,
} from "@vllm-object-storage-model-serving/shared";
import { isPublishJobDone, isTransitionalServingState } from "@/lib/revision-format";
import { qk } from "@/lib/generated/query-keys";

// Query keys are GENERATED from the API contract (`pnpm gen:api`) and their
// hierarchy is declared in `scripts/gen/api-gen.config.json`, so invalidating
// a parent key still reaches its children and no hook can invent a key the API
// cannot answer. Re-exported here because this module is the data layer's
// public surface: components and tests import `qk` from `@/lib/queries`.
//
// The caching policy below — staleTime, refetchInterval, retry, `enabled`
// gating, the query-vs-mutation choice, and the cache surgery in
// `dropDeletedFileFromCache` — is hand-written on purpose and is never
// generated.
export { qk };

export type Health = Awaited<ReturnType<typeof getHealth>>;

/**
 * Gate a query on something being open/visible. Deliberately the only option we
 * expose, so callers can't drift the caching policy per call site — the ⌘K
 * palette reuses `useFiles`' key (and therefore its cache) instead of fetching
 * its own private, smaller list.
 */
export interface QueryGate {
  enabled?: boolean;
}

export function useFiles(prefix = "", limit = 100, { enabled = true }: QueryGate = {}) {
  return useQuery<FileMetadata[], ApiError>({
    queryKey: qk.files(prefix, limit),
    queryFn: () => getFiles(prefix, limit),
    enabled,
  });
}

export function useFileStats({ enabled = true }: QueryGate = {}) {
  return useQuery({
    queryKey: qk.stats(),
    queryFn: getFileStats,
    enabled,
  });
}

export function useUploadActivity(days = 7) {
  return useQuery({
    queryKey: qk.uploadActivity(days),
    queryFn: () => getUploadActivity(days),
  });
}

// Presigned preview URL — only fetched when `enabled` is true (e.g., when
// the dialog opens for a specific file). Kept short-lived (60s) because
// the URL itself has a presigned expiry and is cheap to regenerate.
export function usePreviewUrl(key: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.preview(key ?? ""),
    queryFn: () => getPreviewUrl(key as string),
    enabled: enabled && !!key,
    staleTime: 60_000,
  });
}

// Rich metadata for an already-stored file. The server recomputes it on demand
// (a full object download), so it's only fetched when `enabled` — i.e. the
// preview dialog is open AND the user expands "Detailed metadata". Kept
// short-lived like the preview URL; cheap correctness under key overwrites.
export function useFileDetail(key: string | undefined, enabled: boolean) {
  return useQuery<FileMetadataDetail, ApiError>({
    queryKey: qk.detail(key ?? ""),
    queryFn: () => getFileDetail(key as string),
    enabled: enabled && !!key,
    staleTime: 60_000,
  });
}

// Health poll for the top-of-app B2 banner. `retry: false` and letting a
// failed fetch leave `data` undefined keeps a down API silent (the
// per-component ErrorState covers that); the banner only reacts to an up API
// reporting b2_connected: false. Polls every 60s and on window focus.
export function useHealth() {
  return useQuery<Health>({
    queryKey: qk.health(),
    queryFn: getHealth,
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: false,
  });
}

/**
 * Drop a deleted object from every cached file list, plus its own cached
 * preview/detail entries.
 *
 * Invalidation alone is not enough: the refetch re-lists the whole bucket and
 * took 5-6s in practice, so the success toast fired while the row was still
 * listed — and using that stale row's Preview 404'd. Editing the cache makes
 * the row disappear with the toast; the invalidation that follows still
 * reconciles against the server.
 *
 * Exported for tests — the mutation below is its only production caller.
 */
export function dropDeletedFileFromCache(qc: QueryClient, fileKey: string) {
  qc.setQueriesData<FileMetadata[]>(
    // Partial key: matches qk.files(prefix, limit) for every prefix/limit.
    { queryKey: [...qk.all, "files"] },
    (previous) =>
      previous ? previous.filter((file) => file.key !== fileKey) : previous,
  );
  // A presigned URL for a deleted key can only 404 now.
  qc.removeQueries({ queryKey: qk.preview(fileKey) });
  qc.removeQueries({ queryKey: qk.detail(fileKey) });
}

/**
 * Fetch a download URL for one file.
 *
 * A mutation, not a query: it has a server side effect (it bumps the download
 * counter) and it must never be cached or replayed. Being a mutation is also
 * what gives the UI an honest pending state — the old code awaited the presign
 * inside a plain click handler, so a slow round trip left the screen completely
 * unchanged and a user could not tell a working download from a dead button.
 *
 * The caller performs the navigation (see `lib/browser-download.ts`) and gets
 * `isPending` / `variables` for the pending row.
 */
export function useDownloadUrl() {
  const qc = useQueryClient();
  return useMutation<FileUrlResponse, ApiError, FileMetadata>({
    mutationFn: (file) => getDownloadUrl(file.key),
    // The server counted a download, so the dashboard's "Total Downloads" is
    // now stale. Cheap: /files/stats reads a cached bucket listing.
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.stats() }),
  });
}

/** Download URL by key, for lists that hold keys rather than FileMetadata (the Library). */
export function useDownloadKeyUrl() {
  const qc = useQueryClient();
  return useMutation<FileUrlResponse, ApiError, string>({
    mutationFn: (key) => getDownloadUrl(key),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.stats() }),
  });
}

export function useDeleteFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fileKey: string) => deleteFile(fileKey),
    onSuccess: (_data, fileKey) => {
      // Remove the row immediately, then reconcile everything (lists, stats,
      // activity) against the server in the background.
      dropDeletedFileFromCache(qc, fileKey);
      qc.invalidateQueries({ queryKey: qk.all });
    },
  });
}

// ---- Models, revisions, publish jobs ---------------------------------------
//
// Path parameters are not part of the generated keys (the generator keys on
// query parameters), so per-entity keys extend the generated parent key. That
// keeps the hierarchy: invalidating qk.revisions() reaches every detail too.

export function useModels() {
  return useQuery({ queryKey: qk.models(), queryFn: getModels });
}

export function useRevisions(model?: string) {
  return useQuery({
    queryKey: qk.revisions(model),
    queryFn: () => getRevisions(model),
  });
}

export function revisionDetailKey(model: string, revision: string) {
  return [...qk.revisionDetail(), model, revision] as const;
}

export function useRevision(model: string, revision: string) {
  return useQuery<RevisionDetail, ApiError>({
    queryKey: revisionDetailKey(model, revision),
    queryFn: () => getRevision(model, revision),
    retry: (count, error) => !error.isNotFound && count < 2,
  });
}

export function useInspectSource() {
  return useMutation<SourceInspection, ApiError, SourceInspectRequest>({
    mutationFn: inspectSource,
  });
}

export function usePublishRevision() {
  return useMutation<PublishJob, ApiError, PublishRequest>({
    mutationFn: publishRevision,
  });
}

/** Polls a publish job every second until it succeeds or fails. */
export function usePublishJob(jobId: string | null) {
  const qc = useQueryClient();
  return useQuery<PublishJob, ApiError>({
    queryKey: [...qk.publishJob(), jobId ?? ""],
    queryFn: async () => {
      const job = await getPublishJob(jobId as string);
      if (isPublishJobDone(job.state)) {
        // A finished job changes what B2 holds: refresh every list built on it.
        qc.invalidateQueries({ queryKey: qk.revisions() });
        qc.invalidateQueries({ queryKey: qk.models() });
        qc.invalidateQueries({ queryKey: [...qk.all, "library"] });
      }
      return job;
    },
    enabled: !!jobId,
    refetchInterval: (query) =>
      query.state.data && isPublishJobDone(query.state.data.state) ? false : 1_000,
  });
}

export function useVerifyRevision() {
  return useMutation<VerifyResult, ApiError, { model: string; revision: string }>({
    mutationFn: ({ model, revision }) => verifyRevision(model, revision),
  });
}

export function useDeleteRevision() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ model, revision, confirm }: { model: string; revision: string; confirm: string }) =>
      deleteRevision(model, revision, confirm),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.all }),
  });
}

// ---- Serving -----------------------------------------------------------------

/** Polls fast (2s) while vLLM is starting, slowly (15s) otherwise. */
export function useServing() {
  return useQuery<ServingStatus, ApiError>({
    queryKey: qk.serving(),
    queryFn: getServing,
    refetchInterval: (query) =>
      isTransitionalServingState(query.state.data?.state) ? 2_000 : 15_000,
  });
}

function useServingMutation<TVars>(fn: (vars: TVars) => Promise<ServingStatus>) {
  const qc = useQueryClient();
  return useMutation<ServingStatus, ApiError, TVars>({
    mutationFn: fn,
    onSuccess: (status) => {
      qc.setQueryData(qk.serving(), status);
      qc.invalidateQueries({ queryKey: qk.revisions() });
      qc.invalidateQueries({ queryKey: qk.health() });
    },
  });
}

export function useStartServing() {
  return useServingMutation<ServeRequest>(startServing);
}

export function useStopServing() {
  return useServingMutation<void>(() => stopServing());
}

export function useServingLogs(tail = 200, { enabled = true }: QueryGate = {}) {
  const serving = useServing();
  return useQuery({
    queryKey: qk.servingLogs(tail),
    queryFn: () => getServingLogs(tail),
    enabled,
    refetchInterval: isTransitionalServingState(serving.data?.state) ? 3_000 : false,
  });
}

export function useSendPrompt(onAnswered?: (result: PromptResult) => void) {
  return useMutation<PromptResult, ApiError, PromptRequest>({
    mutationFn: sendPrompt,
    onSuccess: (result) => onAnswered?.(result),
  });
}

// ---- Library and server settings -------------------------------------------

export function useLibrary(model?: string, revision?: string) {
  return useQuery({
    queryKey: qk.library(model, revision),
    queryFn: () => getLibrary(model, revision),
  });
}

export function useServerSettings() {
  return useQuery({
    queryKey: qk.serverSettings(),
    queryFn: getServerSettings,
    staleTime: 5 * 60_000,
  });
}
