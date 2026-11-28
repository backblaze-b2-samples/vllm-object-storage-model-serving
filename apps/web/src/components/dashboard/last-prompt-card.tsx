"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import { MessageSquare } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { LAST_PROMPT_STORAGE_KEY, parseLastPrompt } from "@/lib/prompt-preferences";
import { shortRevision } from "@/lib/revision-format";
import { formatDate } from "@/lib/utils";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROMPT_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** The last prompt answered in this browser, and the revision that answered it. */
export function LastPromptCard() {
  // localStorage is client-only: the server snapshot is null, so SSR markup is
  // the empty state and the client fills in after hydration without an effect.
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const last = useMemo(() => parseLastPrompt(raw), [raw]);

  return (
    <Card className="h-full">
      <CardHeader className="border-b border-border py-4 px-5">
        <CardTitle className="card-title">Last prompt</CardTitle>
      </CardHeader>
      <CardContent className="p-5">
        {!last ? (
          <EmptyState
            icon={MessageSquare}
            title="No prompts yet"
            description="Start a revision on Serving and send a prompt."
            action={
              <Button asChild size="sm">
                <Link href="/serving">Open Serving</Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">{last.prompt}</p>
            <p className="whitespace-pre-wrap">{last.text}</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-mono">
                {last.model}@{shortRevision(last.revision)}
              </span>
              , {last.latency_ms} ms
              {last.answered_at ? `, ${formatDate(last.answered_at)}` : ""}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
