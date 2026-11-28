"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, Loader2, Play } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RevisionServingBadge } from "@/components/revisions/serving-badge";
import type { PublishJob } from "@vllm-object-storage-model-serving/shared";
import { usePublishJobs, useRevisions, useStartServing } from "@/lib/queries";
import {
  activePublishJobFor,
  isPublishJobDone,
  publishOverallProgress,
  shortRevision,
} from "@/lib/revision-format";
import { formatDate, humanizeBytes } from "@/lib/utils";

export function revisionHref(model: string, revision: string) {
  return `/revisions/${encodeURIComponent(model)}/${encodeURIComponent(revision)}`;
}

/**
 * The row for a revision whose publish is running, built from the job alone so
 * it reads the same whether or not its prefix is listed on B2 yet (before the
 * upload starts it is not; mid-upload it is, as an incomplete prefix whose
 * listed size and file count are partial): files done/total and the size of
 * the whole publish, from the job.
 */
function PublishingRow({ job }: { job: PublishJob }) {
  return (
    <TableRow>
      <TableCell className="font-medium">{job.model}</TableCell>
      <TableCell className="font-mono">{shortRevision(job.revision)}</TableCell>
      <TableCell className="hidden md:table-cell tabular-nums">
        {job.files_done}/{job.files_total}
      </TableCell>
      <TableCell className="tabular-nums">{humanizeBytes(job.bytes_total)}</TableCell>
      <TableCell className="hidden lg:table-cell">-</TableCell>
      <TableCell className="hidden md:table-cell">-</TableCell>
      <TableCell>
        <Badge variant="outline" className="gap-1 tabular-nums">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          Publishing… {publishOverallProgress(job)}% overall
        </Badge>
      </TableCell>
      <TableCell />
    </TableRow>
  );
}

/**
 * Published (and incomplete) revisions, newest first. A row whose publish is
 * still running is a `PublishingRow` instead of "Incomplete" (the jobs list
 * polls every second while a job runs and refreshes this list when it ends).
 * Complete rows carry a Serve action.
 */
export function RevisionsTable({ model, limit }: { model?: string; limit?: number }) {
  const router = useRouter();
  const { data, isLoading, error, refetch } = useRevisions(model);
  const { data: jobs } = usePublishJobs();
  const serve = useStartServing();

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  const rows = limit ? (data ?? []).slice(0, limit) : (data ?? []);
  // A publish writes nothing to B2 while it downloads, so its prefix is not
  // listed yet: show running jobs without a row as their own rows on top.
  const pending = (jobs ?? []).filter(
    (j) =>
      !isPublishJobDone(j.state) &&
      (!model || j.model === model) &&
      !(data ?? []).some((r) => r.model === j.model && r.revision === j.revision),
  );
  if (rows.length === 0 && pending.length === 0) {
    return (
      <EmptyState
        icon={Boxes}
        title="No model revisions yet"
        description="Publish a revision, or use Publish demo revisions for the two pinned SmolLM2 commits."
      />
    );
  }

  const onServe = (m: string, revision: string) =>
    serve.mutate(
      { model: m, revision },
      {
        onSuccess: () => {
          toast.success(`Starting vLLM on ${m}@${shortRevision(revision)}`, {
            description: "Weights stream from B2; follow progress on the Serving page.",
          });
          router.push("/serving");
        },
        onError: (e) => toast.error("Could not start serving", { description: e.message }),
      },
    );

  return (
    <Table aria-label="Model revisions">
      <TableHeader>
        <TableRow>
          <TableHead>Model</TableHead>
          <TableHead>Revision</TableHead>
          <TableHead className="hidden md:table-cell">Files</TableHead>
          <TableHead>Size</TableHead>
          <TableHead className="hidden lg:table-cell">License</TableHead>
          <TableHead className="hidden md:table-cell">Published</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pending.map((j) => (
          <PublishingRow key={j.job_id} job={j} />
        ))}
        {rows.map((r) => {
          const job = r.complete ? undefined : activePublishJobFor(jobs, r.model, r.revision);
          if (job) return <PublishingRow key={r.prefix} job={job} />;
          const starting =
            serve.isPending &&
            serve.variables?.model === r.model &&
            serve.variables?.revision === r.revision;
          return (
            <TableRow key={r.prefix}>
              <TableCell className="font-medium">{r.model}</TableCell>
              <TableCell>
                <Link
                  href={revisionHref(r.model, r.revision)}
                  className="font-mono text-primary underline-offset-4 hover:underline"
                >
                  {shortRevision(r.revision)}
                </Link>
              </TableCell>
              <TableCell className="hidden md:table-cell tabular-nums">{r.file_count}</TableCell>
              <TableCell className="tabular-nums">{humanizeBytes(r.total_bytes)}</TableCell>
              <TableCell className="hidden lg:table-cell">{r.license ?? "unknown"}</TableCell>
              <TableCell className="hidden md:table-cell">
                {r.published_at ? formatDate(r.published_at) : "-"}
              </TableCell>
              <TableCell className="space-x-1">
                <RevisionServingBadge model={r.model} revision={r.revision} />
                {r.complete ? (
                  <Badge variant="secondary">Complete</Badge>
                ) : (
                  <Badge variant="destructive">Incomplete</Badge>
                )}
              </TableCell>
              <TableCell className="text-right">
                {r.complete && !r.is_serving && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => onServe(r.model, r.revision)}
                    disabled={serve.isPending}
                    aria-label={`Serve ${r.model}@${shortRevision(r.revision)}`}
                  >
                    {starting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Serve
                  </Button>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
