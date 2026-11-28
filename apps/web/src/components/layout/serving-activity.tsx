"use client";

import Link from "next/link";
import { Loader2 } from "lucide-react";

import { useServing } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";

/**
 * App-wide vLLM startup feedback, mounted in the header next to the publish
 * chip: a "Starting vLLM…" chip linking to /serving while a session loads.
 * Startup takes minutes on a CPU laptop, so it must be visible from any page.
 */
export function ServingActivity() {
  const { data: s } = useServing();
  if (s?.state !== "starting") return null;
  return (
    <Link
      href="/serving"
      className="flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs text-nav-foreground hover:bg-white/15"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      <span className="hidden sm:inline">
        Starting vLLM{s.model ? ` · ${s.model}@${shortRevision(s.revision)}` : ""}
      </span>
      <span className="sr-only sm:hidden">Starting vLLM</span>
    </Link>
  );
}
