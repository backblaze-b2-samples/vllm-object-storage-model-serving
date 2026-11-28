"use client";

import Link from "next/link";
import { Boxes } from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
import { useRevisions } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { formatDate, humanizeBytes } from "@/lib/utils";

export function revisionHref(model: string, revision: string) {
  return `/revisions/${encodeURIComponent(model)}/${encodeURIComponent(revision)}`;
}

/** Published (and incomplete) revisions, newest first. */
export function RevisionsTable({ model, limit }: { model?: string; limit?: number }) {
  const { data, isLoading, error, refetch } = useRevisions(model);

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading) return <Skeleton className="h-40 w-full" />;
  const rows = limit ? (data ?? []).slice(0, limit) : (data ?? []);
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={Boxes}
        title="No model revisions yet"
        description="Publish a revision, or use Publish demo revisions for the two pinned SmolLM2 commits."
      />
    );
  }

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
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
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
              {r.is_serving && <Badge>Serving</Badge>}
              {r.complete ? (
                <Badge variant="secondary">Complete</Badge>
              ) : (
                <Badge variant="destructive">Incomplete</Badge>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
