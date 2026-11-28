"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Download, Library } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { revisionHref } from "@/components/revisions/revisions-table";
import type { LibraryEntry } from "@vllm-object-storage-model-serving/shared";
import { startBrowserDownload } from "@/lib/browser-download";
import { useDownloadKeyUrl, useLibrary } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { humanizeBytes } from "@/lib/utils";

const KIND_VARIANT: Record<string, "default" | "secondary" | "outline"> = {
  weights: "default",
  manifest: "secondary",
};

/** model -> revision -> entries, preserving the API's sorted order. */
export function groupLibrary(entries: LibraryEntry[]) {
  const models = new Map<string, Map<string, LibraryEntry[]>>();
  for (const e of entries) {
    const revisions = models.get(e.model) ?? new Map<string, LibraryEntry[]>();
    revisions.set(e.revision, [...(revisions.get(e.revision) ?? []), e]);
    models.set(e.model, revisions);
  }
  return models;
}

/** Asset explorer scoped to MODELS_ROOT: every published file, grouped. */
export function LibraryBrowser() {
  const { data = [], isLoading, error, refetch } = useLibrary();
  const download = useDownloadKeyUrl();
  const grouped = useMemo(() => groupLibrary(data), [data]);

  const onDownload = (e: LibraryEntry) =>
    download.mutate(e.key, {
      onSuccess: ({ url }) => {
        if (!startBrowserDownload(url, e.path)) toast.error(`Couldn't download ${e.path}`);
      },
      onError: (err) => toast.error(err.message),
    });

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading) return <Skeleton className="h-64 w-full" />;
  if (grouped.size === 0) {
    return (
      <EmptyState
        icon={Library}
        title="The library is empty"
        description="Published model revisions appear here, grouped by model and revision."
      />
    );
  }

  return (
    <div className="space-y-6">
      {Array.from(grouped.entries()).map(([model, revisions]) => (
        <Card key={model}>
          <CardHeader className="border-b border-border py-4 px-5">
            <CardTitle className="card-title">{model}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 p-5">
            {Array.from(revisions.entries()).map(([revision, files]) => {
              const hasManifest = files.some((f) => f.kind === "manifest");
              const total = files.reduce((n, f) => n + f.size_bytes, 0);
              return (
                <section key={revision} aria-label={`${model} revision ${shortRevision(revision)}`}>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Link
                      href={revisionHref(model, revision)}
                      className="font-mono text-sm text-primary underline-offset-4 hover:underline"
                    >
                      {shortRevision(revision)}
                    </Link>
                    <Badge variant={hasManifest ? "secondary" : "destructive"}>
                      {hasManifest ? "manifest present" : "no manifest (incomplete)"}
                    </Badge>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {files.length} objects, {humanizeBytes(total)}
                    </span>
                  </div>
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {files.map((f) => (
                      <li key={f.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={f.key}>
                          {f.path}
                        </span>
                        <Badge variant={KIND_VARIANT[f.kind] ?? "outline"}>{f.kind}</Badge>
                        <span className="w-20 text-right text-xs tabular-nums text-muted-foreground">
                          {humanizeBytes(f.size_bytes)}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          aria-label={`Download ${f.path}`}
                          disabled={download.isPending && download.variables === f.key}
                          onClick={() => onDownload(f)}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
