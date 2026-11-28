"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useServerSettings } from "@/lib/queries";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(8rem,0.4fr)_1fr] gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-all font-mono text-xs sm:text-sm">{value}</span>
    </div>
  );
}

/** Read-only view of GET /settings/server: set through the API's environment. */
export function ServerConfigCard() {
  const { data, isLoading, error, refetch } = useServerSettings();

  return (
    <Card>
      <CardHeader className="border-b border-border py-4 px-5">
        <CardTitle className="card-title">Server</CardTitle>
      </CardHeader>
      <CardContent className="p-5 space-y-3">
        {error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : isLoading || !data ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <Row label="Models root" value={data.models_root} />
            <Row label="Serving runtime" value={data.serving_runtime} />
            <Row label="vLLM image" value={data.vllm_image} />
            <Row label="vLLM port" value={data.vllm_port} />
            <Row label="vLLM" value={data.vllm_version} />
            <Row label="Run:ai Model Streamer" value={data.streamer_version} />
            <Row
              label="Serving key"
              value={
                data.read_key_configured ? (
                  <Badge variant="secondary">read-only key</Badge>
                ) : (
                  <Badge variant="destructive">upload key (set a read-only key)</Badge>
                )
              }
            />
            <Row label="Attribution" value={data.attribution_token} />
            <p className="pt-2 text-xs text-muted-foreground">
              Read-only. Change these in the API&apos;s environment (see .env.example) and
              restart the API.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
