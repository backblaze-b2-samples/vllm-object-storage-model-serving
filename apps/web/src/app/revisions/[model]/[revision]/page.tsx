"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { RevisionActions } from "@/components/revisions/revision-actions";
import { RevisionServingBadge } from "@/components/revisions/serving-badge";
import { useRevision } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { formatDate, humanizeBytes } from "@/lib/utils";

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(7rem,0.3fr)_1fr] gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-all">{children}</span>
    </div>
  );
}

export default function RevisionDetailPage() {
  const params = useParams<{ model: string; revision: string }>();
  const model = decodeURIComponent(params.model);
  const revision = decodeURIComponent(params.revision);
  const { data: r, isLoading, error, refetch } = useRevision(model, revision);

  return (
    <div className="space-y-8">
      <div className="animate-fade-in flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <h1 className="page-title">
            {model}@<span className="font-mono">{shortRevision(revision)}</span>
          </h1>
          <p className="mt-1.5 font-mono text-xs text-muted-foreground break-all">{revision}</p>
        </div>
        <Button asChild size="sm" variant="outline" className="h-8">
          <Link href="/revisions">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            All revisions
          </Link>
        </Button>
      </div>

      {error ? (
        <ErrorState error={error} title="Couldn't load this revision" onRetry={() => refetch()} />
      ) : isLoading || !r ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="space-y-6 min-w-0">
            <Card>
              <CardHeader className="border-b border-border py-4 px-5">
                <CardTitle className="card-title">Revision</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 p-5">
                <Fact label="Status">
                  <span className="space-x-1">
                    <RevisionServingBadge model={r.model} revision={r.revision} />
                    <Badge variant={r.complete ? "secondary" : "destructive"}>
                      {r.complete ? "Complete" : "Incomplete"}
                    </Badge>
                  </span>
                </Fact>
                <Fact label="Source">
                  {r.repo_id ? (
                    <span>
                      {r.repo_id}{" "}
                      <span className="font-mono text-xs">
                        @{shortRevision(r.manifest?.source.revision)}
                      </span>
                    </span>
                  ) : (
                    "unknown (no manifest)"
                  )}
                </Fact>
                <Fact label="License">{r.license ?? "unknown"}</Fact>
                <Fact label="S3 URI">
                  <span className="font-mono text-xs">{r.s3_uri}</span>
                </Fact>
                <Fact label="Size">
                  {humanizeBytes(r.total_bytes)} in {r.file_count} files
                </Fact>
                <Fact label="Published">{r.published_at ? formatDate(r.published_at) : "-"}</Fact>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border py-4 px-5">
                <CardTitle className="card-title">Files</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table aria-label="Files in this revision">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Path</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>SHA-256</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {r.files.map((f) => (
                      <TableRow key={f.path}>
                        <TableCell className="font-mono text-xs">{f.path}</TableCell>
                        <TableCell className="tabular-nums">{humanizeBytes(f.size_bytes)}</TableCell>
                        <TableCell className="font-mono text-xs" title={f.sha256 ?? undefined}>
                          {f.sha256 ? `${f.sha256.slice(0, 16)}...` : "-"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {r.manifest && (
              <Card>
                <CardHeader className="border-b border-border py-4 px-5">
                  <CardTitle className="card-title">b2-manifest.json</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <pre className="max-h-96 overflow-auto p-5 text-xs">
                    {JSON.stringify(r.manifest, null, 2)}
                  </pre>
                </CardContent>
              </Card>
            )}
          </div>
          <RevisionActions revision={r} />
        </div>
      )}
    </div>
  );
}
