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

export const PUBLISH_DONE_STATES = ["succeeded", "failed"] as const;

export function isPublishJobDone(state: string | null | undefined): boolean {
  return state === "succeeded" || state === "failed";
}

/** 0-100 progress for a publish job, by bytes uploaded. */
export function publishProgress(job: {
  state: string;
  bytes_done: number;
  bytes_total: number;
}): number {
  if (job.state === "succeeded") return 100;
  if (job.bytes_total <= 0) return 0;
  return Math.min(100, Math.round((job.bytes_done / job.bytes_total) * 100));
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
