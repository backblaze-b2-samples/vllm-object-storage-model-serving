/**
 * Pure formatting for model revisions, publish jobs and the serving session.
 * Kept out of components so the mappings are unit-tested without rendering.
 */

export const SHORT_REVISION_LENGTH = 7;

export function shortRevision(revision: string | null | undefined): string {
  return (revision ?? "").slice(0, SHORT_REVISION_LENGTH);
}

export const SERVING_STATES = ["stopped", "starting", "ready", "failed"] as const;
export type ServingStateName = (typeof SERVING_STATES)[number];

export type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

/** Badge label and variant for a serving state. Unknown states read as stopped. */
export function servingBadge(state: string | null | undefined): {
  label: string;
  variant: BadgeVariant;
} {
  switch (state) {
    case "ready":
      return { label: "Ready", variant: "default" };
    case "starting":
      return { label: "Starting", variant: "secondary" };
    case "failed":
      return { label: "Failed", variant: "destructive" };
    default:
      return { label: "Stopped", variant: "outline" };
  }
}

export function isTransitionalServingState(state: string | null | undefined): boolean {
  return state === "starting";
}

/**
 * Badge for a revision row/detail, from the LIVE serving status rather than the
 * revision list's `is_serving` (which only says "selected" and is refreshed on
 * a slower cadence): "Starting" (busy) while vLLM loads it, "Serving" only once
 * it is ready, "Serving failed" after a failed start, nothing otherwise.
 */
export function revisionServingBadge(
  serving: { state?: string | null; model?: string | null; revision?: string | null } | undefined,
  model: string,
  revision: string,
): { label: string; variant: BadgeVariant; busy: boolean } | null {
  if (!serving || serving.model !== model || serving.revision !== revision) return null;
  switch (serving.state) {
    case "ready":
      return { label: "Serving", variant: "default", busy: false };
    case "starting":
      return { label: "Starting", variant: "secondary", busy: true };
    case "failed":
      return { label: "Serving failed", variant: "destructive", busy: false };
    default:
      return null;
  }
}

/**
 * Loader-log lines that belong to the CURRENT serving session. A log response
 * from another session (the previous one, still cached or in flight right
 * after a switch) is ignored, so its progress never shows for the new session.
 */
export function currentSessionLines(
  logs: { session_id?: string | null; lines: readonly string[] } | undefined,
  sessionId: string | null | undefined,
): readonly string[] | undefined {
  if (!logs || !sessionId || logs.session_id !== sessionId) return undefined;
  return logs.lines;
}

export const PUBLISH_DONE_STATES = ["succeeded", "failed"] as const;

export function isPublishJobDone(state: string | null | undefined): boolean {
  return state === "succeeded" || state === "failed";
}

type JobRef = { job_id: string; state: string };

/**
 * Jobs that were running in `previous` and are done in `next`: the moment to
 * refresh the revision lists and tell the user. A job first seen already done
 * (e.g. after a reload) is not "just finished".
 */
export function finishedPublishJobs<T extends JobRef>(
  previous: readonly JobRef[] | undefined,
  next: readonly T[],
): T[] {
  if (!previous) return [];
  const wasRunning = new Set(
    previous.filter((j) => !isPublishJobDone(j.state)).map((j) => j.job_id),
  );
  return next.filter((j) => wasRunning.has(j.job_id) && isPublishJobDone(j.state));
}

/** The running job publishing `model@revision`, if any (newest first wins). */
export function activePublishJobFor<
  T extends JobRef & { model: string; revision: string },
>(jobs: readonly T[] | undefined, model: string, revision: string): T | undefined {
  return (jobs ?? []).find(
    (j) => j.model === model && j.revision === revision && !isPublishJobDone(j.state),
  );
}

/** 0-100 progress for a publish job: bytes downloaded, then bytes uploaded. */
export function publishProgress(job: {
  state: string;
  bytes_done: number;
  bytes_total: number;
}): number {
  if (job.state === "succeeded") return 100;
  if (job.bytes_total <= 0) return 0;
  return Math.min(100, Math.round((job.bytes_done / job.bytes_total) * 100));
}

/**
 * 0-100 progress across the whole publish, for compact displays (list rows,
 * header chip) that show no stage name: download is the first half, upload the
 * second; the stage-local `publishProgress` would drop from 100 back to 0.
 */
export function publishOverallProgress(job: {
  state: string;
  bytes_done: number;
  bytes_total: number;
}): number {
  const stage = publishProgress(job) / 2;
  switch (job.state) {
    case "succeeded":
      return 100;
    case "downloading":
      return Math.round(stage);
    case "uploading":
      return Math.min(99, Math.round(50 + stage));
    case "verifying":
      return 99;
    default:
      return 0;
  }
}

const STATE_LABELS: Record<string, string> = {
  queued: "Queued",
  downloading: "Downloading from the source",
  uploading: "Uploading to B2",
  verifying: "Checking sizes on B2",
  succeeded: "Published",
  failed: "Failed",
};

export function publishStateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

/** `s3://bucket/models/x/<rev>/` -> `models/x/<rev>/` for compact display. */
export function prefixFromUri(uri: string | null | undefined): string {
  if (!uri) return "";
  return uri.replace(/^s3:\/\/[^/]+\//, "");
}
