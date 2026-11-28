"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Plus, Search, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { PublishProgress } from "./publish-progress";
import { PUBLISH_DEFAULTS, publishSchema, type PublishValues } from "@/lib/publish-schema";
import { useInspectSource, usePublishRevision } from "@/lib/queries";
import { humanizeBytes } from "@/lib/utils";

/**
 * Create a model revision: inspect a Hugging Face repo at a commit (license,
 * files), then publish it to B2 with live progress. The API writes the
 * manifest last, so an interrupted publish never looks servable.
 */
export function PublishDialog() {
  const [open, setOpen] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const form = useForm<PublishValues>({
    resolver: zodResolver(publishSchema),
    defaultValues: PUBLISH_DEFAULTS,
  });
  const inspect = useInspectSource();
  const publish = usePublishRevision();
  const inspection = inspect.data;

  const onInspect = form.handleSubmit((values) =>
    inspect.mutate({ repo_id: values.repo_id, revision: values.revision }),
  );
  const onPublish = form.handleSubmit((values) =>
    publish.mutate(
      {
        repo_id: values.repo_id,
        revision: values.revision,
        model: values.model || null,
        force: values.force,
      },
      {
        onSuccess: (job) => setJobId(job.job_id),
        onError: (error) =>
          toast.error(
            error.code === "manifest_exists" ? "Already published" : "Publish refused",
            { description: error.message },
          ),
      },
    ),
  );

  const reset = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setJobId(null);
      inspect.reset();
      publish.reset();
      form.reset(PUBLISH_DEFAULTS);
    }
  };

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-8">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Publish revision
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Publish a model revision</DialogTitle>
          <DialogDescription>
            Copies a public Hugging Face model at an exact commit into its own B2 prefix
            and writes a SHA-256 manifest last. Only safetensors weights are published.
          </DialogDescription>
        </DialogHeader>

        {jobId ? (
          <PublishProgress jobId={jobId} />
        ) : (
          <Form {...form}>
            <form onSubmit={onPublish} className="space-y-4">
              <FormField
                control={form.control}
                name="repo_id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Repository</FormLabel>
                    <FormControl>
                      <Input placeholder="HuggingFaceTB/SmolLM2-135M-Instruct" {...field} />
                    </FormControl>
                    <FormDescription>public Hugging Face model repo</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="revision"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Revision</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="5a33ba103645800d7b3790c4448546c1b73efc71"
                        className="font-mono"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      a commit keeps the published files reproducible
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="model"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Model name (optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="smollm2-135m-instruct" {...field} />
                    </FormControl>
                    <FormDescription>derived from the repo id when empty</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="force"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-md border border-border p-3">
                    <div className="space-y-0.5">
                      <FormLabel>Replace</FormLabel>
                      <FormDescription>replace an existing manifest</FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} />
                    </FormControl>
                  </FormItem>
                )}
              />

              {inspect.error && (
                <p role="alert" className="text-sm text-destructive">
                  {inspect.error.message}
                </p>
              )}
              {inspection && (
                <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {inspection.publishable ? (
                      <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
                    )}
                    <span className="font-medium">
                      {inspection.publishable ? "Publishable" : "Not publishable"}
                    </span>
                    <Badge variant="outline">license: {inspection.license ?? "none"}</Badge>
                    <span className="font-mono text-xs text-muted-foreground">
                      {inspection.revision}
                    </span>
                  </div>
                  {inspection.reasons.length > 0 && (
                    <ul className="list-disc pl-5 text-destructive">
                      {inspection.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  )}
                  <ul className="max-h-40 overflow-auto font-mono text-xs" aria-label="Source files">
                    {inspection.files.map((f) => (
                      <li
                        key={f.path}
                        className={f.included ? "" : "text-muted-foreground line-through"}
                      >
                        {f.path} ({humanizeBytes(f.size_bytes)})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onInspect}
                  disabled={inspect.isPending}
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  {inspect.isPending ? "Inspecting..." : "Inspect"}
                </Button>
                <Button
                  type="submit"
                  disabled={publish.isPending || (inspection ? !inspection.publishable : false)}
                >
                  {publish.isPending ? "Starting..." : "Publish"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
