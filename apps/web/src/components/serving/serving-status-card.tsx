"use client";

import Link from "next/link";
import { Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ServingBadge } from "@/components/revisions/serving-badge";
import { revisionHref } from "@/components/revisions/revisions-table";
import { useServing, useStopServing } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { formatDate } from "@/lib/utils";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(8rem,0.35fr)_1fr] gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-all">{children}</span>
    </div>
  );
}

/** The single vLLM session: what is loaded, from which s3:// prefix, and its state. */
export function ServingStatusCard() {
  const { data: s, isLoading, error, refetch } = useServing();
  const stop = useStopServing();

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border py-4 px-5 space-y-0">
        <CardTitle className="card-title flex items-center gap-2">
          vLLM server <ServingBadge state={s?.state} />
        </CardTitle>
        <Button
          size="sm"
          variant="outline"
          className="h-8"
          disabled={!s || s.state === "stopped" || stop.isPending}
          onClick={() =>
            stop.mutate(undefined, {
              onSuccess: () => toast.success("vLLM stopped"),
              onError: (e) => toast.error("Could not stop vLLM", { description: e.message }),
            })
          }
        >
          <Square className="h-3.5 w-3.5" aria-hidden="true" />
          Stop
        </Button>
      </CardHeader>
      <CardContent className="space-y-3 p-5" aria-live="polite">
        {error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : isLoading || !s ? (
          <Skeleton className="h-32 w-full" />
        ) : s.state === "stopped" ? (
          <p className="text-sm text-muted-foreground">
            Nothing is being served. Pick a published revision below to start vLLM; it
            streams the weights straight from the B2 prefix.
          </p>
        ) : (
          <>
            <Row label="Revision">
              {s.model && s.revision ? (
                <Link
                  href={revisionHref(s.model, s.revision)}
                  className="font-mono text-primary underline-offset-4 hover:underline"
                >
                  {s.model}@{shortRevision(s.revision)}
                </Link>
              ) : (
                "-"
              )}
            </Row>
            <Row label="Source commit">
              <span className="font-mono text-xs">{s.source_revision ?? "-"}</span>
            </Row>
            <Row label="Selected prefix">
              <span className="font-mono text-xs">{s.s3_uri ?? "-"}</span>
            </Row>
            <Row label="Loaded root">
              <span className="font-mono text-xs">
                {s.loaded_root ?? (s.state === "starting" ? "waiting for /v1/models" : "-")}
              </span>
            </Row>
            <Row label="Runtime">
              {s.runtime}
              {s.image ? ` (${s.image})` : ""}; vLLM {s.vllm_version}, Run:ai Model Streamer{" "}
              {s.streamer_version}
            </Row>
            <Row label="Started">{s.started_at ? formatDate(s.started_at) : "-"}</Row>
            <Row label="Ready">{s.ready_at ? formatDate(s.ready_at) : "-"}</Row>
            {s.state === "starting" && (
              <p className="text-sm text-muted-foreground">
                Streaming weights from B2. On a CPU laptop this takes a few minutes; the
                log below shows the streamer&apos;s progress.
              </p>
            )}
            {s.error && (
              <p role="alert" className="text-sm text-destructive">
                {s.error}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
