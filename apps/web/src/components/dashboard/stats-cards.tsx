"use client";

import { Boxes, GitCommit, HardDrive, Server } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { ServingBadge } from "@/components/revisions/serving-badge";
import { useModels, useServing } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";
import { humanizeBytes } from "@/lib/utils";

/** Models, revisions and stored bytes (from B2 itself), plus the serving session. */
export function StatsCards() {
  const models = useModels();
  const serving = useServing();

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
  const cards = [
    { title: "Models", value: list.length, icon: Boxes },
    {
      title: "Revisions",
      value: list.reduce((n, m) => n + m.revision_count, 0),
      icon: GitCommit,
    },
    {
      title: "Stored on B2",
      value: humanizeBytes(list.reduce((n, m) => n + m.total_bytes, 0)),
      icon: HardDrive,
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
            {models.isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="stat-value">{card.value}</div>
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
          {serving.isLoading ? (
            <Skeleton className="h-8 w-24" />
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
