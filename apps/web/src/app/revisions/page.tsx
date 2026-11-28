"use client";

import { Suspense, useState } from "react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PublishDemoButton } from "@/components/revisions/publish-demo-button";
import { PublishDialog } from "@/components/revisions/publish-dialog";
import { RevisionsTable } from "@/components/revisions/revisions-table";
import { useModels } from "@/lib/queries";

const ALL = "__all__";

export default function RevisionsPage() {
  const [model, setModel] = useState<string>(ALL);
  const { data: models = [] } = useModels();

  return (
    <div className="space-y-8">
      <div className="animate-fade-in flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <h1 className="page-title">Model Revisions</h1>
          <p className="mt-1.5 max-w-prose text-sm text-muted-foreground">
            Every revision lives under its own B2 prefix with a SHA-256 manifest. A
            revision is servable only once its manifest exists.
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <PublishDemoButton />
          {/* PublishDialog reads `?publish=1` (useSearchParams), which needs a
              Suspense boundary on a prerendered page. */}
          <Suspense>
            <PublishDialog />
          </Suspense>
        </div>
      </div>
      <Card className="animate-fade-in-up stagger-2">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border py-4 px-5 space-y-0">
          <CardTitle className="card-title">Revisions</CardTitle>
          <Select value={model} onValueChange={setModel}>
            <SelectTrigger className="w-56" aria-label="Filter by model">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All models</SelectItem>
              {models.map((m) => (
                <SelectItem key={m.model} value={m.model}>
                  {m.model}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent className="p-0">
          <RevisionsTable model={model === ALL ? undefined : model} />
        </CardContent>
      </Card>
    </div>
  );
}
