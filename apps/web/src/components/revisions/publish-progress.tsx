"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import {
  isPublishJobDone,
  publishOverallProgress,
  publishProgress,
  publishStateLabel,
  shortRevision,
} from "@/lib/revision-format";
import { usePublishJobFromList } from "@/lib/queries";
import { humanizeBytes } from "@/lib/utils";

/**
 * Live progress of one publish job, read from the shared jobs poll (every
 * second while a job runs). Every
 * non-terminal stage shows a spinner, so a stage that is busy without moving
 * bytes (queued, the size check) never looks frozen.
 */
export function PublishProgress({ jobId }: { jobId: string }) {
  const { data: job, error } = usePublishJobFromList(jobId);

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error.message}
      </p>
    );
  }
  if (!job) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Starting publish...
      </p>
    );
  }
  const done = isPublishJobDone(job.state);
  const pct = publishProgress(job);
  return (
    <div className="space-y-3" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">
          {job.model}@{shortRevision(job.revision)}
        </span>
        <span
          className={`flex items-center gap-1.5 ${
            job.state === "failed" ? "text-destructive" : "text-muted-foreground"
          }`}
        >
          {!done && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {job.state === "succeeded" && (
            <CheckCircle2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          )}
          {job.state === "failed" && <XCircle className="h-3.5 w-3.5" aria-hidden="true" />}
          {publishStateLabel(job.state)}
          {!done && ` · ${pct}% · ${publishOverallProgress(job)}% overall`}
        </span>
      </div>
      <Progress value={pct} aria-label="Publish progress" />
      <p className="text-xs text-muted-foreground tabular-nums">
        {job.files_done}/{job.files_total} files, {humanizeBytes(job.bytes_done)} of{" "}
        {humanizeBytes(job.bytes_total)}
      </p>
      {!done && (
        <p className="text-xs text-muted-foreground">
          You can close this; publishing continues in the background. The Revisions list
          shows its progress, and you get a notification when it finishes.
        </p>
      )}
      {job.error && (
        <p role="alert" className="text-sm text-destructive">
          {job.error}
        </p>
      )}
    </div>
  );
}
