"use client";

import { Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { useServing } from "@/lib/queries";
import { revisionServingBadge, servingBadge } from "@/lib/revision-format";

/** State of the single vLLM server; spins while it is starting. */
export function ServingBadge({ state }: { state: string | null | undefined }) {
  const { label, variant } = servingBadge(state);
  return (
    <Badge variant={variant} className="gap-1" aria-label={`Serving state: ${label}`}>
      {state === "starting" && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {label}
    </Badge>
  );
}

/**
 * Serving badge for one revision (lists and detail), read from the live serving
 * status so a revision vLLM is still loading reads "Starting", never "Serving".
 */
export function RevisionServingBadge({ model, revision }: { model: string; revision: string }) {
  const { data } = useServing();
  const badge = revisionServingBadge(data, model, revision);
  if (!badge) return null;
  return (
    <Badge variant={badge.variant} className="gap-1">
      {badge.busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
      {badge.label}
    </Badge>
  );
}
