"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Square } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ServingBadge } from "@/components/revisions/serving-badge";
import { revisionHref } from "@/components/revisions/revisions-table";
import { formatElapsed, startupStage, streamerProgress } from "@/lib/loading-progress";
import { useServing, useServingLogs, useStopServing } from "@/lib/queries";
import { currentSessionLines, shortRevision } from "@/lib/revision-format";
import { useHydrated } from "@/lib/use-hydrated";
import { formatDate } from "@/lib/utils";

/**
 * A 1s clock while `key` is set: `now`, and how long `key` has held its current
 * value (the time spent in the current startup step). State is only set from
 * timer callbacks, and a new key restarts the step counter.
 */
function useStepClock(key: string | null) {
  const [clock, setClock] = useState<{ key: string; since: number; now: number } | null>(null);
  useEffect(() => {
    if (!key) return;
    const since = Date.now();
    const tick = () => setClock({ key, since, now: Date.now() });
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [key]);
  if (!key || !clock || clock.key !== key) return { now: null, stepMs: 0 };
  return { now: clock.now, stepMs: clock.now - clock.since };
}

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
  const { data, isLoading, error, refetch } = useServing();
  // Render the server's skeleton until hydrated (see useHydrated).
  const hydrated = useHydrated();
  const s = hydrated ? data : undefined;
  const stop = useStopServing();
  const starting = s?.state === "starting";
  // Same query (and cache) as the loader log panel, keyed by session; it polls
  // while vLLM is starting, which is what moves the step and the weight-loading
  // bar below. Lines from another session (the one a switch just replaced)
  // never count, so a switch starts at step 1, not at 272/272.
  const { data: logs } = useServingLogs(200, { enabled: starting });
  const lines = starting ? currentSessionLines(logs, s?.session_id) : undefined;
  const loading = starting ? streamerProgress(lines) : null;
  const stage = starting ? startupStage(lines) : null;
  const clock = useStepClock(stage ? `${s?.session_id}:${stage.step}` : null);
  const startedAt = s?.started_at ? Date.parse(s.started_at) : NaN;
  const totalMs = clock.now !== null && Number.isFinite(startedAt) ? clock.now - startedAt : null;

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
            {starting && stage && (
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-xs font-medium text-muted-foreground tabular-nums">
                  Step {stage.step} of {stage.total}
                  {/* Counters tick every second: kept out of the polite live region. */}
                  {totalMs !== null && (
                    <span aria-hidden="true"> · {formatElapsed(totalMs)} since start</span>
                  )}
                </p>
                <div
                  className="flex gap-1"
                  role="progressbar"
                  aria-label="vLLM startup steps"
                  aria-valuemin={1}
                  aria-valuemax={stage.total}
                  aria-valuenow={stage.step}
                >
                  {Array.from({ length: stage.total }, (_, i) => (
                    <span
                      key={i}
                      className={`h-1 flex-1 rounded-full ${
                        i < stage.step ? "bg-primary" : "bg-muted"
                      }`}
                    />
                  ))}
                </div>
                <p className="flex items-center gap-2 text-sm font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {stage.label}
                    {loading && loading.done < loading.total && ` · ${loading.pct}%`}
                  </span>
                  <span
                    aria-hidden="true"
                    className="ml-auto text-xs font-normal text-muted-foreground tabular-nums"
                  >
                    {formatElapsed(clock.stepMs)}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {stage.detail ?? "Waiting for the first lines from the new vLLM container…"}
                </p>
                {loading && stage.streaming && (
                  <>
                    <Progress value={loading.pct} aria-label="Weight loading progress" />
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {loading.done}/{loading.total} tensors loaded by Run:ai Model Streamer
                    </p>
                  </>
                )}
                <p className="text-xs text-muted-foreground">
                  On a CPU laptop this takes a minute or two; the steps and the loader log
                  follow vLLM&apos;s own log every few seconds.
                </p>
              </div>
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
