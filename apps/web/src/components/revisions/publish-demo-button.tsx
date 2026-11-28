"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PublishProgress } from "./publish-progress";
import { DEMO_MODEL, DEMO_REPO_ID, DEMO_REVISIONS } from "@/lib/demo-revisions";
import { usePublishRevision } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";

/**
 * Publish the two pinned fixture revisions (fixtures/models.yaml). A revision
 * that is already published is reported and skipped, never replaced.
 */
export function PublishDemoButton() {
  const publish = usePublishRevision();
  const [jobs, setJobs] = useState<string[]>([]);

  const run = async () => {
    setJobs([]);
    for (const rev of DEMO_REVISIONS) {
      try {
        const job = await publish.mutateAsync({
          repo_id: DEMO_REPO_ID,
          revision: rev.commit,
          model: DEMO_MODEL,
          force: false,
        });
        setJobs((prev) => [...prev, job.job_id]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        toast.info(`Revision ${rev.label} (${shortRevision(rev.commit)})`, {
          description: message,
        });
      }
    }
  };

  return (
    <div className="space-y-3">
      <Button
        size="sm"
        variant="outline"
        className="h-8"
        onClick={run}
        disabled={publish.isPending}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {publish.isPending ? "Publishing..." : "Publish demo revisions"}
      </Button>
      {jobs.map((id) => (
        <PublishProgress key={id} jobId={id} />
      ))}
    </div>
  );
}
