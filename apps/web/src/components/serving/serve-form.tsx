"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRevisions, useServing, useStartServing } from "@/lib/queries";
import { PUBLISH_HREF } from "@/lib/publish-schema";
import { shortRevision } from "@/lib/revision-format";
import { formatDate } from "@/lib/utils";

/**
 * Start vLLM on a published revision, or switch to another one. A switch is a
 * prefix change plus a restart: the API stops the container and starts a new
 * one on the new s3:// prefix.
 */
export function ServeForm() {
  const {
    data: revisions = [],
    isPending: revisionsPending,
    error: revisionsError,
    refetch: refetchRevisions,
  } = useRevisions();
  const { data: serving } = useServing();
  const start = useStartServing();
  const complete = useMemo(() => revisions.filter((r) => r.complete), [revisions]);
  const models = useMemo(() => Array.from(new Set(complete.map((r) => r.model))), [complete]);

  const [pickedModel, setPickedModel] = useState<string | null>(null);
  const [pickedRevision, setPickedRevision] = useState<string | null>(null);
  // Defaults: the served model, else the first; newest revision of that model.
  const model = pickedModel ?? serving?.model ?? models[0] ?? "";
  const options = complete.filter((r) => r.model === model);
  const revision =
    pickedRevision && options.some((r) => r.revision === pickedRevision)
      ? pickedRevision
      : (options[0]?.revision ?? "");
  const isCurrent =
    serving?.state !== "stopped" && serving?.model === model && serving?.revision === revision;

  const submit = () =>
    start.mutate(
      { model, revision },
      {
        onSuccess: () =>
          toast.success(`Starting ${model}@${shortRevision(revision)}`, {
            description: "Streaming weights from B2.",
          }),
        onError: (e) => toast.error("Could not start serving", { description: e.message }),
      },
    );

  return (
    <Card>
      <CardHeader className="border-b border-border py-4 px-5">
        <CardTitle className="card-title">Serve or switch</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-5">
        {/* Error and loading come first: an unanswered or failed list is not
            "no complete revisions" (it used to say so while the API was
            unreachable, and flashed it on every load). */}
        {revisionsError ? (
          <ErrorState error={revisionsError} onRetry={() => refetchRevisions()} />
        ) : revisionsPending ? (
          <Skeleton className="h-20 w-full" />
        ) : complete.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No complete revisions yet.{" "}
            <Link href={PUBLISH_HREF} className="text-primary underline-offset-4 hover:underline">
              Publish one on Model Revisions
            </Link>{" "}
            first.
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="serve-model">Model</Label>
                <Select
                  value={model}
                  onValueChange={(v) => {
                    setPickedModel(v);
                    setPickedRevision(null);
                  }}
                >
                  <SelectTrigger id="serve-model">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="serve-revision">Revision</Label>
                <Select value={revision} onValueChange={setPickedRevision}>
                  <SelectTrigger id="serve-revision" className="font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((r) => (
                      <SelectItem key={r.revision} value={r.revision} className="font-mono">
                        {shortRevision(r.revision)}
                        {r.published_at ? ` (${formatDate(r.published_at)})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Button onClick={submit} disabled={!revision || start.isPending}>
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {serving && serving.state !== "stopped" && !isCurrent
                ? "Switch to this revision"
                : isCurrent
                  ? "Restart this revision"
                  : "Start serving"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
