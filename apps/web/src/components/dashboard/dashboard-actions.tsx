"use client";

import Link from "next/link";
import { Plus, Server } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PUBLISH_HREF } from "@/lib/publish-schema";
import { useRevisions } from "@/lib/queries";

/**
 * The dashboard's call to action follows the demo's next step: with no
 * complete revision yet, Publish is primary (serving has nothing to load);
 * once one exists, Open Serving is primary and Publish stays one click away.
 */
export function DashboardActions() {
  const { data } = useRevisions();
  const hasComplete = (data ?? []).some((r) => r.complete);
  // Until the list answers, keep the publish-first layout: it is the right
  // first step for a new bucket and never points at an empty Serving page.
  const publishFirst = !hasComplete;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild size="sm" variant={publishFirst ? "default" : "outline"} className="h-8">
        <Link href={PUBLISH_HREF}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Publish a revision
        </Link>
      </Button>
      <Button asChild size="sm" variant={publishFirst ? "outline" : "default"} className="h-8">
        <Link href="/serving">
          <Server className="h-3.5 w-3.5" aria-hidden="true" />
          Open Serving
        </Link>
      </Button>
    </div>
  );
}
