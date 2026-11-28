"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { PublishJob } from "@vllm-object-storage-model-serving/shared";
import { usePublishJobs } from "@/lib/queries";
import {
  finishedPublishJobs,
  isPublishJobDone,
  publishOverallProgress,
  shortRevision,
} from "@/lib/revision-format";

/**
 * App-wide publish feedback, mounted in the header so it survives closing the
 * publish dialog and navigating: a "Publishing…" chip while any job runs, and
 * a toast when one finishes.
 */
export function PublishActivity() {
  const { data: jobs } = usePublishJobs();
  const previous = useRef<PublishJob[] | undefined>(undefined);

  useEffect(() => {
    if (!jobs) return;
    for (const job of finishedPublishJobs(previous.current, jobs)) {
      const name = `${job.model}@${shortRevision(job.revision)}`;
      if (job.state === "succeeded") {
        toast.success(`Published ${name}`, {
          description: "The manifest is written; the revision is ready to serve.",
        });
      } else {
        toast.error(`Publish failed: ${name}`, { description: job.error ?? undefined });
      }
    }
    previous.current = jobs;
  }, [jobs]);

  const running = jobs?.find((j) => !isPublishJobDone(j.state));
  if (!running) return null;
  return (
    <Link
      href="/revisions"
      className="flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs text-nav-foreground hover:bg-white/15"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      <span className="hidden sm:inline">
        Publishing {running.model}@{shortRevision(running.revision)} ·
      </span>
      <span className="sr-only sm:hidden">Publishing</span>
      <span className="tabular-nums">{publishOverallProgress(running)}% overall</span>
    </Link>
  );
}
