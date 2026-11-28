"use client";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useServing, useServingLogs } from "@/lib/queries";

/** Loader logs of the current session (credentials redacted by the API). */
export function LogsPanel() {
  const { data, error, refetch, isFetching } = useServingLogs(200);
  const { data: serving } = useServing();
  const lines = data?.lines ?? [];
  const empty = error
    ? `Couldn't read the loader log: ${error.message}`
    : serving?.state === "starting"
      ? "Waiting for the first lines from the new vLLM container…"
      : "No log for the current session.";

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border py-4 px-5 space-y-0">
        <CardTitle className="card-title">Loader log</CardTitle>
        <Button
          size="sm"
          variant="ghost"
          className="h-8"
          onClick={() => refetch()}
          disabled={isFetching}
          aria-label="Refresh log"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {lines.length === 0 ? (
          <p
            role={error ? "alert" : undefined}
            className={`p-5 text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}
          >
            {empty}
          </p>
        ) : (
          <pre
            className="max-h-96 overflow-auto p-5 text-[11px] leading-relaxed"
            aria-label="vLLM loader log"
          >
            {lines.join("\n")}
          </pre>
        )}
        {data?.session_id && (
          <p className="border-t border-border px-5 py-2 text-xs text-muted-foreground">
            Session {data.session_id}; saved under .local/serving/{data.session_id}/vllm.log
          </p>
        )}
      </CardContent>
    </Card>
  );
}
