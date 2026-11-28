"use client";

import { Boxes, GitCommit, HardDrive, Server } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ServingBadge } from "@/components/revisions/serving-badge";
import { usePublishJobs, useModels, useRevisions, useServing } from "@/lib/queries";
import { activePublishJobFor, shortRevision } from "@/lib/revision-format";
import { useHydrated } from "@/lib/use-hydrated";
import { humanizeBytes } from "@/lib/utils";

/**
 * Models, revisions and stored bytes (from B2 itself), plus the serving session.
 *
 * The tiles count what B2 holds right now, so a revision mid-upload is already
 * in "Revisions" and its uploaded bytes in "Stored on B2"; while that is the
 * case the tiles say so ("incl. 1 still publishing"). The revisions and jobs
 * queries are the ones the Recent revisions table already holds (same keys).
 */
export function StatsCards() {
  const models = useModels();
  const serving = useServing();
  const { data: revisions } = useRevisions();
  const { data: jobs } = usePublishJobs();
  const hydrated = useHydrated();
  const inFlight = (revisions ?? []).filter(
    (r) => !r.complete && activePublishJobFor(jobs, r.model, r.revision),
  );
  const inFlightBytes = inFlight.reduce((n, r) => n + r.total_bytes, 0);

  if (models.error) {
    return (
      <Card>
        <CardContent className="p-0">
          <ErrorState error={models.error} onRetry={() => models.refetch()} />
        </CardContent>
      </Card>
    );
  }

  const list = models.data ?? [];
  const s = serving.data;
  const publishing = inFlight.length > 0;
  const cards = [
    { title: "Models", value: list.length, icon: Boxes, note: null },
    {
      title: "Revisions",
      value: list.reduce((n, m) => n + m.revision_count, 0),
      icon: GitCommit,
      note: publishing ? `incl. ${inFlight.length} still publishing` : null,
    },
    {
      title: "Stored on B2",
      value: humanizeBytes(list.reduce((n, m) => n + m.total_bytes, 0)),
      icon: HardDrive,
      note: publishing ? `incl. ${humanizeBytes(inFlightBytes)} uploaded so far by a running publish` : null,
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card, i) => (
        <Card key={card.title} className={`card-hover animate-fade-in-up stagger-${i + 1}`}>
          <CardHeader className="flex flex-row items-center justify-between pt-4 pb-2 px-4 space-y-0">
            <CardTitle className="text-xs font-semibold text-muted-foreground">
              {card.title}
            </CardTitle>
            <div className="stat-icon-wrap">
              <card.icon className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent className="pb-5 px-4">
            {/* Skeletons until hydrated, as on the server (see useHydrated). */}
            {!hydrated || models.isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <>
                <div className="stat-value">{card.value}</div>
                {card.note && (
                  <p className="mt-1 text-xs text-muted-foreground">{card.note}</p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      ))}
      <Card className="card-hover animate-fade-in-up stagger-4">
        <CardHeader className="flex flex-row items-center justify-between pt-4 pb-2 px-4 space-y-0">
          <CardTitle className="text-xs font-semibold text-muted-foreground">Serving</CardTitle>
          <div className="stat-icon-wrap">
            <Server className="h-4 w-4" />
          </div>
        </CardHeader>
        <CardContent className="space-y-1 pb-5 px-4">
          {!hydrated || serving.isLoading ? (
            <Skeleton className="h-8 w-24" />
          ) : serving.error ? (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t read the serving status: {serving.error.message}
            </p>
          ) : (
            <>
              <ServingBadge state={s?.state} />
              <div className="font-mono text-sm">
                {s?.model && s.state !== "stopped"
                  ? `${s.model}@${shortRevision(s.revision)}`
                  : "nothing served"}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
