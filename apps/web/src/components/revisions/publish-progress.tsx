"use client";

import { Progress } from "@/components/ui/progress";
import { publishProgress, publishStateLabel, shortRevision } from "@/lib/revision-format";
import { usePublishJob } from "@/lib/queries";
import { humanizeBytes } from "@/lib/utils";

/** Live progress of one publish job (polled every second until done). */
export function PublishProgress({ jobId }: { jobId: string }) {
  const { data: job, error } = usePublishJob(jobId);

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error.message}
      </p>
    );
  }
  if (!job) {
    return <p className="text-sm text-muted-foreground">Starting publish...</p>;
  }
  const pct = publishProgress(job);
  return (
    <div className="space-y-3" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">
          {job.model}@{shortRevision(job.revision)}
        </span>
        <span className={job.state === "failed" ? "text-destructive" : "text-muted-foreground"}>
          {publishStateLabel(job.state)}
        </span>
      </div>
      <Progress value={pct} aria-label="Publish progress" />
      <p className="text-xs text-muted-foreground tabular-nums">
        {job.files_done}/{job.files_total} files, {humanizeBytes(job.bytes_done)} of{" "}
        {humanizeBytes(job.bytes_total)}
      </p>
      {job.error && (
        <p role="alert" className="text-sm text-destructive">
          {job.error}
        </p>
      )}
    </div>
  );
}
