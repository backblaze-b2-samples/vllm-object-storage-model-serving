import { LogsPanel } from "@/components/serving/logs-panel";
import { PromptPlayground } from "@/components/serving/prompt-playground";
import { ServeForm } from "@/components/serving/serve-form";
import { ServingStatusCard } from "@/components/serving/serving-status-card";

export default function ServingPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in border-b border-border pb-5">
        <h1 className="page-title">Serving</h1>
        <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">
          One vLLM server at a time, started from a B2 prefix with Run:ai Model Streamer.
          Switching revisions changes the prefix and restarts the server.
        </p>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6 min-w-0">
          <ServingStatusCard />
          <ServeForm />
        </div>
        <div className="space-y-6 min-w-0">
          <PromptPlayground />
          <LogsPanel />
        </div>
      </div>
    </div>
  );
}
