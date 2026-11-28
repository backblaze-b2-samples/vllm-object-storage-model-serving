"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Info, Play, Plus, Search, XCircle } from "lucide-react";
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
import { revisionHref } from "./revisions-table";
import {
  PUBLISH_DEFAULTS,
  PUBLISH_PARAM,
  alreadyPublishedRevision,
  publishDefaults,
  publishSchema,
  unpublishedDemoCommit,
  type PublishValues,
} from "@/lib/publish-schema";
import {
  useInspectSource,
  usePublishJobs,
  usePublishRevision,
  useRevisions,
  useServing,
  useStartServing,
} from "@/lib/queries";
import { isPublishJobDone, shortRevision } from "@/lib/revision-format";
import { humanizeBytes } from "@/lib/utils";

/**
 * Create a model revision: inspect a Hugging Face repo at a commit (license,
 * files), then publish it to B2 with live progress. The API writes the
 * manifest last, so an interrupted publish never looks servable.
 *
 * The publish runs server-side, so closing the dialog never stops it.
 * Reopening the dialog while a job is running picks that job back up and keeps
 * showing it through Published (with Open / Serve next steps) or Failed, and
 * `/revisions?publish=1` (the dashboard's Publish CTA) opens it directly.
 */
export function PublishDialog() {
  const [open, setOpen] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  // True after "Publish another": show the form even while a job runs.
  const [wantsForm, setWantsForm] = useState(false);
  const form = useForm<PublishValues>({
    resolver: zodResolver(publishSchema),
    defaultValues: PUBLISH_DEFAULTS,
  });
  const inspect = useInspectSource();
  const publish = usePublishRevision();
  const { data: jobs } = usePublishJobs();
  const runningJob = jobs?.find((j) => !isPublishJobDone(j.state));
  const inspection = inspect.data;
  const revisions = useRevisions();
  const serving = useServing();
  const serve = useStartServing();
  // Detect "already published" from the form itself, before submit: the server
  // would refuse with manifest_exists, and a toast alone left no way forward.
  const watched = useWatch({ control: form.control });
  const existing = alreadyPublishedRevision(revisions.data, {
    repo_id: watched.repo_id ?? "",
    revision: watched.revision ?? "",
    model: watched.model ?? "",
  });
  const blockedByExisting = !!existing && !watched.force;
  const nextDemo = unpublishedDemoCommit(revisions.data);
  const isServed = (model: string, revision: string) =>
    serving.data?.model === model &&
    serving.data?.revision === revision &&
    serving.data?.state !== "stopped";
  const existingServed = !!existing && isServed(existing.model, existing.revision);

  // Deep link from the dashboard CTA (`?publish=1`): open once, then drop the
  // param so closing and reloading does not reopen it. Syncing UI state from
  // the URL is the documented escape hatch for react-hooks/set-state-in-effect.
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!params.get(PUBLISH_PARAM)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true);
    form.reset(publishDefaults(revisions.data));
    router.replace(pathname, { scroll: false });
  }, [params, router, pathname, form, revisions.data]);
  // Opened while a publish is running (dialog reopened, page reloaded): adopt
  // that job, so the dialog keeps showing it through its terminal state
  // (Published / Failed) instead of dropping back to the form when it stops
  // being "running". Adjusting state during render is React's documented
  // pattern for state derived from changing data.
  if (open && !wantsForm && !jobId && runningJob) setJobId(runningJob.job_id);
  const shownJob = jobs?.find((j) => j.job_id === jobId);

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
        onError: (error) => {
          // Published elsewhere since the list was fetched: refresh it so the
          // "already published" panel and its next steps appear.
          if (error.code === "manifest_exists") revisions.refetch();
          toast.error(
            error.code === "manifest_exists" ? "Already published" : "Publish refused",
            { description: error.message },
          );
        },
      },
    ),
  );

  const clearForm = () => {
    inspect.reset();
    publish.reset();
    form.reset(publishDefaults(revisions.data));
  };
  const reset = (next: boolean) => {
    setOpen(next);
    if (next) form.reset(publishDefaults(revisions.data));
    if (!next) {
      setJobId(null);
      setWantsForm(false);
      clearForm();
    }
  };
  const serveRevision = (model: string, revision: string) =>
    serve.mutate(
      { model, revision },
      {
        onSuccess: () => {
          toast.success(`Starting vLLM on ${model}@${shortRevision(revision)}`, {
            description: "Weights stream from B2; follow progress on the Serving page.",
          });
          reset(false);
          router.push("/serving");
        },
        onError: (e) => toast.error("Could not start serving", { description: e.message }),
      },
    );
  const onServeExisting = () => {
    if (existing) serveRevision(existing.model, existing.revision);
  };
  const switchToDemoCommit = (commit: string) => {
    inspect.reset();
    form.setValue("revision", commit, { shouldValidate: true });
  };
  // "Publish another": back to the form; a still-running job keeps going and
  // stays visible in the Revisions list.
  const publishAnother = () => {
    setJobId(null);
    setWantsForm(true);
    clearForm();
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
          <div className="space-y-4">
            <PublishProgress jobId={jobId} />
            {shownJob?.state === "succeeded" && (
              <div role="status" className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline" className="h-8">
                  <Link
                    href={revisionHref(shownJob.model, shownJob.revision)}
                    onClick={() => reset(false)}
                  >
                    Open revision
                  </Link>
                </Button>
                {isServed(shownJob.model, shownJob.revision) ? (
                  <Button asChild size="sm" variant="outline" className="h-8">
                    <Link href="/serving" onClick={() => reset(false)}>
                      Already serving: open Serving
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8"
                    onClick={() => serveRevision(shownJob.model, shownJob.revision)}
                    disabled={serve.isPending}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {serve.isPending ? "Starting..." : "Serve this revision"}
                  </Button>
                )}
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={publishAnother}>
                Publish another
              </Button>
              <Button type="button" onClick={() => reset(false)}>
                Close
              </Button>
            </DialogFooter>
          </div>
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
                      <Input placeholder="e.g. HuggingFaceTB/SmolLM2-135M-Instruct" {...field} />
                    </FormControl>
                    <FormDescription>
                      public Hugging Face model repo; prefilled with the recommended demo
                    </FormDescription>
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
                        placeholder="e.g. a full 40-character commit hash"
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
                      <Input placeholder="e.g. smollm2-135m-instruct" {...field} />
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

              {existing && blockedByExisting && (
                <div
                  role="status"
                  className="space-y-3 rounded-md border border-primary/40 bg-primary/5 p-3 text-sm"
                >
                  <p className="flex items-start gap-2">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      <span className="font-mono">
                        {existing.model}@{shortRevision(existing.revision)}
                      </span>{" "}
                      is already published in B2. Open or serve it, pick another commit,
                      or turn on Replace to publish it again.
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button asChild size="sm" variant="outline" className="h-8">
                      <Link
                        href={revisionHref(existing.model, existing.revision)}
                        onClick={() => reset(false)}
                      >
                        Open revision
                      </Link>
                    </Button>
                    {existingServed ? (
                      <Button asChild size="sm" variant="outline" className="h-8">
                        <Link href="/serving" onClick={() => reset(false)}>
                          Already serving: open Serving
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={onServeExisting}
                        disabled={serve.isPending}
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        {serve.isPending ? "Starting..." : "Serve this revision"}
                      </Button>
                    )}
                    {nextDemo && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={() => switchToDemoCommit(nextDemo.commit)}
                      >
                        Use demo commit {nextDemo.label} ({shortRevision(nextDemo.commit)})
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {inspect.error && (
                <p role="alert" className="text-sm text-destructive">
                  {inspect.error.message}
                </p>
              )}
              {inspection && (
                <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {blockedByExisting ? (
                      <Info className="h-4 w-4 text-primary" aria-hidden="true" />
                    ) : inspection.publishable ? (
                      <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
                    ) : (
                      <XCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
                    )}
                    <span className="font-medium">
                      {blockedByExisting
                        ? "Already published"
                        : inspection.publishable
                          ? "Publishable"
                          : "Not publishable"}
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
                  disabled={
                    publish.isPending ||
                    blockedByExisting ||
                    (inspection ? !inspection.publishable : false)
                  }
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
