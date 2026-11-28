"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Play, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { RevisionDetail } from "@vllm-object-storage-model-serving/shared";
import { useDeleteRevision, useStartServing, useVerifyRevision } from "@/lib/queries";
import { shortRevision } from "@/lib/revision-format";

/** Run verbs for one revision: serve (start or switch), verify, delete. */
export function RevisionActions({ revision: r }: { revision: RevisionDetail }) {
  const router = useRouter();
  const serve = useStartServing();
  const verify = useVerifyRevision();
  const remove = useDeleteRevision();
  const [confirm, setConfirm] = useState("");
  const short = shortRevision(r.revision);

  const onServe = () =>
    serve.mutate(
      { model: r.model, revision: r.revision },
      {
        onSuccess: () => {
          toast.success(`Starting vLLM on ${r.model}@${short}`, {
            description: "Weights stream from B2; follow progress on the Serving page.",
          });
          router.push("/serving");
        },
        onError: (e) => toast.error("Could not start serving", { description: e.message }),
      },
    );

  const onDelete = () =>
    remove.mutate(
      { model: r.model, revision: r.revision, confirm },
      {
        onSuccess: (res) => {
          toast.success(`Deleted ${r.model}@${short}`, {
            description: `${res.deleted_keys.length} objects removed from this prefix only.`,
          });
          router.push("/revisions");
        },
        onError: (e) => toast.error("Delete refused", { description: e.message }),
      },
    );

  const result = verify.data;

  return (
    <Card>
      <CardHeader className="border-b border-border py-4 px-5">
        <CardTitle className="card-title">Actions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 p-5">
        <div className="flex flex-wrap gap-2">
          <Button onClick={onServe} disabled={!r.complete || serve.isPending}>
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {r.is_serving ? "Restart serving" : "Serve this revision"}
          </Button>
          <Button
            variant="outline"
            onClick={() => verify.mutate({ model: r.model, revision: r.revision })}
            disabled={!r.complete || verify.isPending}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {verify.isPending ? "Re-reading from B2..." : "Verify checksums"}
          </Button>
        </div>
        {!r.complete && (
          <p className="text-sm text-destructive">
            Incomplete: no manifest in this prefix, so it cannot be served or verified.
          </p>
        )}
        {verify.error && (
          <p role="alert" className="text-sm text-destructive">
            {verify.error.message}
          </p>
        )}
        {result && (
          <div className="space-y-1 text-sm" aria-live="polite">
            <p className="flex items-center gap-2 font-medium">
              {result.match ? (
                <CheckCircle2 className="h-4 w-4 text-primary" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
              )}
              {result.match
                ? `All ${result.files.length} files match the manifest`
                : "Mismatch against the manifest"}
            </p>
            {result.files
              .filter((f) => !f.match)
              .map((f) => (
                <p key={f.path} className="font-mono text-xs text-destructive">
                  {f.path}: expected {f.expected_sha256.slice(0, 12)}, got{" "}
                  {(f.actual_sha256 ?? "missing").slice(0, 12)}
                </p>
              ))}
          </div>
        )}

        <div className="space-y-2 rounded-md border border-destructive/40 p-4">
          <p className="text-sm font-medium text-destructive">Danger zone</p>
          <p className="text-sm text-muted-foreground">
            Deletes every object under this revision&apos;s prefix and nothing else.
            {r.is_serving && " Stop or switch serving first."}
          </p>
          <AlertDialog onOpenChange={() => setConfirm("")}>
            <AlertDialogTrigger asChild>
              <Button variant="destructive" size="sm" disabled={r.is_serving}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete revision
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Delete {r.model}@{short}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Removes {r.file_count + (r.complete ? 1 : 0)} objects under{" "}
                  <span className="font-mono">{r.prefix}</span>. There is no undo.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-2">
                <Label htmlFor="confirm-revision">
                  Type <span className="font-mono">{short}</span> to confirm
                </Label>
                <Input
                  id="confirm-revision"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="font-mono"
                  autoComplete="off"
                />
              </div>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={onDelete}
                  disabled={confirm !== short || remove.isPending}
                >
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}
